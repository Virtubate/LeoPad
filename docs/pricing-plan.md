# LeoPad pricing plan (draft)

Status: draft for later. Nothing here is built yet. Figures as of Dec 14, 2026.

## Proposed plans

Every plan includes the full agent with Auto Apply: matching, fit review, a tailored resume per job, cover letters when the form takes one, AI answers to form questions, submission, and inbox tracking.

| Plan | Price | Applications | Price per application |
|---|---|---|---|
| Free | $0 | 25 (first 25, no card) | – |
| Starter | $29 / 30 days | 300 (about 10 a day) | about 9.7¢ |
| Pro | $59 / 30 days | 600 (about 20 a day) | about 9.8¢ |
| Custom | Pick the number of applications and how long they last | See below | 6–10¢ |

Open question: Pro costs the same per application as Starter, so there's no reason to buy it except volume. Options:
- Make it 600 for $49.
- Or keep $59 and add extras: unused applications roll over, priority sending, a higher daily maximum.

### Custom plans

The customer chooses how many applications and how long they last (7 days, 30 days, or a custom 14–90 days). The price depends on the number of applications only; the length only sets when unused ones expire.

| Applications | Price each | Example |
|---|---|---|
| Up to 300 | 10¢ | 150 for $15 |
| 301–1,000 | 8¢ | 600 for $48 |
| Over 1,000 | 6¢ | 2,000 for $120 |

- Minimum purchase $10, because the card fee (about 3% + 30¢) hurts small charges.
- Offer weekly passes as one-off purchases, not a weekly subscription, which would pay the 30¢ fee four times a month.

### Daily limit vs. plan total

- The plan's total is the real limit. The daily limit only paces sending.
- "Send 10 more today" (agent panel or Ask LeoPad) sends past the daily limit, drawing from the same total. The customer just finishes earlier.
- When the total runs out, offer a top-up: 50 more for $6 (about 12¢ each, slightly above plan rates so plans stay the better deal).
- Count only confirmed submissions against the allowance. Failed and on-hold attempts don't count; the price covers what they cost us.

## Unit economics

### What one application costs us today

Measured Dec 13–15 with one user sending 10 a day (OpenRouter usage, the `ai_quota` table, Browserbase sessions):

| Item | Per application sent |
|---|---|
| Tailored resume and cover letter (main model, Sonnet or Grok, writes the whole resume back out) | 8–12¢ |
| AI answers to form questions | 1–2¢ |
| Fit reviews (Claude Haiku, about 0.1¢ each, but 12–27 reviews per application sent) | 1–3¢ |
| Browser session (about 3 minutes at $0.10–0.12 an hour) | about 1¢ |
| **Total** | **about 12–18¢** |

About 33 browser sessions were used to send 10 applications, because failed and on-hold attempts still use the AI and the browser.

### Margins at the proposed prices

Profit is after card fees.

| Cost per application sent | Starter ($29, 300) | Pro ($59, 600) |
|---|---|---|
| Today, about 15¢ | Loss of about $17 | Loss of about $33 |
| About 5¢ | Profit of about $13 (about 47%) | Profit of about $27 (about 47%) |
| About 2¢ | Profit of about $22 (about 77%) | Profit of about $45 (about 78%) |

- Break-even is about 9¢ per application.
- Assume people use all of their allowance, because Auto Apply works through it automatically every day. Plans can't rely on people leaving applications unused.

### Fixed monthly costs

About $150–250 a month:

| Service | Plan | Cost |
|---|---|---|
| Browserbase | Startup | $99 (500 browser hours, 5 GB proxy) |
| Vercel | Pro | $20 (Hobby is for non-commercial use) |
| Neon | Paid | about $19–69. Storage grows about 300 KB per attempt from screenshots and PDFs. |
| Domain, email | | small |
| cron-job.org, Geoapify | Free tiers | $0 |

At about 2¢ per application, roughly 25–40 paying users cover the fixed costs (not counting time or support).

### Watch out for

- **Proxy data** costs $10–12 per GB. At about 5 MB per session, frequent captcha retries through residential proxies could cost about $30 per 600 applications. They must stay rare.
- **The free trial** (25 applications at about 2¢) costs about 50¢ per signup.

## How to get cost per application under about 2¢

1. **Tailoring returns only its changes** (tagline, summary, up to 5 reworded bullets, letter) instead of the whole resume. Expected to cut tailoring cost by about 70%. A cheaper model could take it to about 1¢.
2. **Reuse the resume part of the prompt** (prompt caching), and use OpenRouter's batch pricing for non-urgent work (20–50% off).
3. **Cut fit reviews** to about 3–5 per application sent, with a cheap keyword or embedding filter first.
4. **Write cover letters only when the form has a field for one.**
5. **Reuse a tailored resume** for near-identical postings.
6. **Measure the real cost** per sent application for two weeks before launching paid plans.

## Competitor: Tsenta (tsenta.com, YC S26)

Their pricing:

| Plan | Price | Applications per 30 days | Per application |
|---|---|---|---|
| Starter | $19 | 600 | about 3.2¢ |
| Pro | $39 | 1,500 | about 2.6¢ |
| Power | $99 | 4,500, includes Auto Apply | about 2.2¢ |

- First 25 applications free. Unused applications don't roll over. Only successful submissions count.
- Every plan tailors the resume per job (Off, Honest or Aggressive, with an optional diff to approve), drafts cover letters, writes open-ended answers in the user's voice, submits in their cloud, and routes recruiter replies.
- Auto Apply (submitting without approval) is **only on the $99 Power plan**. On the other plans the user approves each job.
- Ahead of us on coverage (300,000+ career pages, against about 264 companies for us) and on where it can be used: iOS and Android apps, iMessage, WhatsApp, a Chrome extension, an MCP server, and interview prep.

### Where LeoPad can win

- **"Hands-off Auto Apply from $29"**, against Tsenta's $99. This is the main pitch.
- **Unused applications roll over** (Tsenta says theirs don't).
- **A fit review before sending**, so weak fits are skipped. Verify how Tsenta handles this before marketing it.
- **Guardrails on rewriting:** a reworded line can't add a number or fact the resume doesn't have. Compare with Tsenta's "Honest" mode before claiming it's better.

Per application we'd cost about 3 times what Tsenta does, so the pitch has to be about Auto Apply and quality, not raw volume.

## What has to be built before charging

1. **Scheduler throughput.** Today one application goes out per 15-minute run across all users (96 browser runs a day total). It needs to run more often or apply for several users at once (Browserbase allows 25 at a time). The hourly discovery run also needs to cover more users per run.
2. **Allowance tracking.** A per-customer record of plans, passes and top-ups that counts only confirmed submissions.
3. **"Send N more today"** past the daily limit, drawing from the plan total. Today "Send next now" stops at the daily limit, which tops out at 25.
4. **Built-in daily caps that scale with the plan.** They are currently 25 tailored resumes and 120 fit reviews a day.
5. **Payments.** Stripe checkout for plans, custom passes and top-ups.
6. **Launch order:** the two fixed plans and top-ups first, then the custom plan once real usage shows what people buy.
