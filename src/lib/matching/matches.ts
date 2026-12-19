import "server-only";
import { sql } from "@/lib/core/db";
import { filterReason, mergeDuplicatePostings, roleKey, scoreJobs } from "./match";
import { salaryRange } from "@/lib/jobs/salary";
import type { Requirement, Verdict } from "./fit";
import type { Job, Match, SearchProfile, Sponsorship } from "@/lib/core/types";

/** How many matches the Jobs page lists, best first. Good fits and jobs already acted on are listed whatever their rank. */
const MAX_LISTED_MATCHES = 1000;
/** A person's matches are rebuilt from every open job this often; in between, only new jobs are scored. */
const REBUILD_HOURS = 24;
/** How far before the last run "new" starts, so a job saved while that run was reading isn't missed. */
const OVERLAP_MINUTES = 10;
const SAVE_CHUNK = 1000;
/** What scoring reads. Named, so a column added to `jobs` later isn't fetched for every job. */
const JOB_COLUMNS = "key, source, board, company, external_id, title, url, apply_url, location, description, remote, department, posted_at, compensation";
const NEW_DAYS = 3;
const LOAD_CHUNK = 500;
/** Chunks read together: reading is most of a rebuild's time, and three at once took about a third off it. */
const LOADS_AT_ONCE = 3;

interface JobRow {
  key: string;
  source: string;
  board: string;
  company: string;
  external_id: string;
  title: string;
  url: string;
  apply_url: string;
  location: string;
  description: string;
  remote: boolean;
  department: string;
  posted_at: Date | null;
  compensation: string;
}

type Candidate = { key: string; title: string; location: string; remote: boolean };

function toJob(row: JobRow): Job {
  return {
    key: row.key,
    source: row.source,
    board: row.board,
    company: row.company,
    externalId: row.external_id,
    title: row.title,
    url: row.url,
    applyUrl: row.apply_url,
    location: row.location,
    description: row.description,
    remote: row.remote,
    department: row.department,
    postedAt: row.posted_at ? new Date(row.posted_at) : null,
    compensation: row.compensation,
  };
}

/** How the caller wants the matches brought up to date. */
export interface ComputeOptions {
  /** True for the scheduled run, which also does the daily rebuild. A page someone is waiting on leaves that out. */
  routine?: boolean;
}

/**
 * Brings a person's matches up to date. A rebuild scores every open job and replaces the list; it
 * runs when there is no list yet, when the profile changed, and once a day from the scheduled run
 * (a posting's age and edits move its score). Any other time only jobs first seen since the last
 * run are scored and added, and closed jobs are taken out, so the hourly run reads a few new
 * descriptions instead of all of them.
 *
 * Every match is stored, not only the best ones: the AI review works down the list by score, and a
 * list cut off at the top once filled up with jobs already judged and let nothing new through.
 */
export async function computeMatches(userId: string, profile: SearchProfile, options: ComputeOptions = {}): Promise<void> {
  const [run] = await sql<{ since: Date | null; rebuild: boolean; due: boolean }>(
    `select r.computed_at - make_interval(mins => $2) as since,
            r.full_at is null or r.full_at < coalesce((select updated_at from profiles where user_id = $1), 'epoch') as rebuild,
            r.full_at < now() - make_interval(hours => $3) as due
     from match_runs r where r.user_id = $1`,
    [userId, OVERLAP_MINUTES, REBUILD_HOURS],
  );
  const rebuild = !run || run.rebuild || (options.routine === true && run.due);

  const candidates = rebuild
    ? await sql<Candidate>("select key, title, location, remote from jobs where active")
    : await sql<Candidate>("select key, title, location, remote from jobs where active and first_seen_at > $1", [run.since]);
  const keys = candidates.filter((c) => filterReason(c, profile) === null).map((c) => c.key);
  const scored: Match[] = [];
  const chunks: string[][] = [];
  for (let i = 0; i < keys.length; i += LOAD_CHUNK) chunks.push(keys.slice(i, i + LOAD_CHUNK));
  for (let i = 0; i < chunks.length; i += LOADS_AT_ONCE) {
    const loaded = await Promise.all(
      chunks.slice(i, i + LOADS_AT_ONCE).map((chunk) => sql<JobRow>(`select ${JOB_COLUMNS} from jobs where key = any($1::text[])`, [chunk])),
    );
    // The description is only needed for the score; holding every one until the end took hundreds of megabytes.
    for (const rows of loaded) {
      for (const m of scoreJobs(rows.map(toJob), profile).matches) scored.push({ ...m, job: { ...m.job, description: "" } });
    }
  }
  let matches = mergeDuplicatePostings(scored);

  if (rebuild) {
    await sql("delete from matches where user_id = $1 and not (job_key = any($2::text[]))", [userId, matches.map((m) => m.job.key)]);
  } else {
    await sql("delete from matches m using jobs j where m.user_id = $1 and j.key = m.job_key and not j.active", [userId]);
    // Another posting of a role already on the list waits for the rebuild, which merges the two.
    const listed = await sql<{ job_key: string; company: string; title: string }>(
      "select m.job_key, j.company, j.title from matches m join jobs j on j.key = m.job_key where m.user_id = $1",
      [userId],
    );
    const roles = new Map(listed.map((l) => [roleKey(l.company, l.title), l.job_key]));
    matches = matches.filter((m) => (roles.get(roleKey(m.job.company, m.job.title)) ?? m.job.key) === m.job.key);
  }
  for (let i = 0; i < matches.length; i += SAVE_CHUNK) {
    const chunk = matches.slice(i, i + SAVE_CHUNK);
    await sql(
      `insert into matches (user_id, job_key, score, title_score, skill_score, seniority_score,
                            matched_skills, sponsorship, notes, locations, posting_count)
       select $1, key, score, ts, ss, sen, string_to_array(skills, '|'), sp, string_to_array(nt, '|'),
              string_to_array(locs, '|'), pc
       from unnest($2::text[], $3::real[], $4::real[], $5::real[], $6::real[], $7::text[], $8::text[],
                   $9::text[], $10::text[], $11::int[])
         as t(key, score, ts, ss, sen, skills, sp, nt, locs, pc)
       on conflict (user_id, job_key) do update set
         score = excluded.score, title_score = excluded.title_score, skill_score = excluded.skill_score,
         seniority_score = excluded.seniority_score, matched_skills = excluded.matched_skills,
         sponsorship = excluded.sponsorship, notes = excluded.notes, locations = excluded.locations,
         posting_count = excluded.posting_count`,
      [
        userId,
        chunk.map((m) => m.job.key),
        chunk.map((m) => m.score),
        chunk.map((m) => m.titleScore),
        chunk.map((m) => m.skillScore),
        chunk.map((m) => m.seniorityScore),
        chunk.map((m) => m.matchedSkills.map(stripPipes).join("|")),
        chunk.map((m) => m.sponsorship),
        chunk.map((m) => m.notes.map(stripPipes).join("|")),
        chunk.map((m) => m.locations.map(stripPipes).join("|")),
        chunk.map((m) => m.postingCount),
      ],
    );
  }
  if (rebuild) {
    await sql(
      `insert into match_runs (user_id, computed_at, full_at, jobs_considered, filtered_count) values ($1, now(), now(), $2, $3)
       on conflict (user_id) do update set computed_at = now(), full_at = now(), jobs_considered = $2, filtered_count = $3`,
      [userId, candidates.length, candidates.length - matches.length],
    );
  } else {
    await sql("update match_runs set computed_at = now() where user_id = $1", [userId]);
  }
}

function stripPipes(s: string): string {
  return s.replaceAll("|", "/");
}

/** True when jobs or the profile changed after the user's matches were computed. */
export async function matchesAreStale(userId: string): Promise<boolean> {
  const [row] = await sql<{ stale: boolean }>(
    `select coalesce(
       (select r.computed_at < greatest(
           coalesce((select max(last_fetched_at) from boards), 'epoch'),
           coalesce((select updated_at from profiles where user_id = $1), 'epoch'))
        from match_runs r where r.user_id = $1),
       true) as stale`,
    [userId],
  );
  return row.stale;
}

export interface MatchView {
  key: string;
  title: string;
  company: string;
  url: string;
  applyUrl: string;
  locations: string[];
  compensation: string;
  postedAt: string | null;
  isNew: boolean;
  score: number;
  matchedSkills: string[];
  sponsorship: Sponsorship;
  notes: string[];
  remote: boolean;
  /** Fewest years of experience the posting asks for, or null when it doesn't say. */
  years: number | null;
  pay: { min: number; max: number } | null;
  status: string | null;
  appliedToRepost: string | null;
  fit: { score: number; verdict: Verdict; summary: string; requirements: Requirement[]; gaps: string[]; sample: boolean } | null;
}

export async function listMatches(userId: string): Promise<MatchView[]> {
  const rows = await sql<{
    key: string; title: string; company: string; url: string; apply_url: string; locations: string[];
    location: string; compensation: string; posted_at: Date | null; first_seen_at: Date; score: number;
    matched_skills: string[]; sponsorship: Sponsorship; notes: string[]; status: string | null;
    fit_score: number | null; verdict: Verdict | null; summary: string | null; requirements: Requirement[] | null;
    gaps: string[] | null; fit_model: string | null; remote: boolean; years: number | null;
  }>(
    `select j.key, j.title, j.company, j.url, j.apply_url, m.locations, j.location, j.compensation, j.posted_at,
            j.first_seen_at, m.score, m.matched_skills, m.sponsorship, m.notes, a.status,
            f.score as fit_score, f.verdict, f.summary, f.requirements, f.gaps, f.model as fit_model, j.remote,
            (select min(x[1]::int) from regexp_matches(left(j.description, 20000),
               '(\\d{1,2})\\s*\\+?\\s*(?:-\\s*\\d{1,2}\\s*)?\\+?\\s*years?\\s+(?:of\\s+)?(?:[a-z-]+\\s+){0,3}experience', 'gi') x
             where x[1]::int between 1 and 20) as years
     from (select x.*, row_number() over (order by x.score desc) as rank from matches x where x.user_id = $1) m
     join jobs j on j.key = m.job_key and j.active
     left join applications a on a.user_id = m.user_id and a.job_key = m.job_key
     left join job_fits f on f.user_id = m.user_id and f.job_key = m.job_key
     where m.rank <= $2 or f.verdict in ('good', 'strong') or a.status is not null
     order by coalesce(f.score, m.score) desc, m.score desc`,
    [userId, MAX_LISTED_MATCHES],
  );
  const applied = await sql<{ role_key: string; job_key: string; applied_at: Date | null }>(
    "select role_key, job_key, applied_at from applications where user_id = $1 and applied_at is not null",
    [userId],
  );
  const appliedRoles = new Map(applied.map((a) => [a.role_key, a]));
  // Everything on a board looks new the first time it is fetched, so a job only counts as
  // new if it showed up after that first fetch or was posted recently.
  const firstFetches = await sql<{ source: string; board: string; first: Date }>(
    "select source, board, min(first_seen_at) as first from jobs group by source, board",
  );
  const boardFirstSeen = new Map(firstFetches.map((f) => [`${f.source}:${f.board}`, new Date(f.first).getTime()]));
  const newCutoff = Date.now() - NEW_DAYS * 86_400_000;
  return rows.map((r) => {
    const earlier = appliedRoles.get(roleKey(r.company, r.title));
    const firstSeen = new Date(r.first_seen_at).getTime();
    const boardStart = boardFirstSeen.get(r.key.split(":").slice(0, 2).join(":")) ?? firstSeen;
    const isNew =
      (r.posted_at !== null && new Date(r.posted_at).getTime() >= newCutoff) ||
      (firstSeen >= newCutoff && firstSeen > boardStart + 3_600_000);
    return {
      key: r.key,
      title: r.title,
      company: r.company,
      url: r.url,
      applyUrl: r.apply_url,
      locations: r.locations.length ? r.locations : r.location ? [r.location] : [],
      compensation: r.compensation,
      postedAt: r.posted_at ? new Date(r.posted_at).toISOString() : null,
      isNew,
      score: r.score,
      matchedSkills: r.matched_skills,
      sponsorship: r.sponsorship,
      notes: r.notes,
      remote: r.remote,
      years: r.years,
      pay: salaryRange(r.compensation),
      status: r.status,
      appliedToRepost:
        earlier && earlier.job_key !== r.key && earlier.applied_at ? new Date(earlier.applied_at).toISOString() : null,
      fit:
        r.fit_score === null
          ? null
          : {
              score: r.fit_score,
              verdict: r.verdict!,
              summary: r.summary!,
              requirements: r.requirements ?? [],
              gaps: r.gaps ?? [],
              sample: r.fit_model === "sample",
            },
    };
  });
}
