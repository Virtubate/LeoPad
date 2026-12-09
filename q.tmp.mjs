import { PGlite } from "@electric-sql/pglite";
const db = new PGlite(".pglite");
const r = await db.query(`select m.job_key, m.score, m.sponsorship, j.title, j.company, j.location, j.source, j.url
 from matches m join jobs j on j.key = m.job_key
 where m.user_id = (select user_id from matches group by user_id order by count(*) desc limit 1)
 and j.company not ilike '%lambda%' and j.active
 order by m.score desc limit 25`);
for (const x of r.rows) console.log(x.score, x.sponsorship, x.source, "|", x.title, "|", x.company, "|", x.location, "|", x.url);
