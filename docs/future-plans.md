# Future plans

Ideas agreed on but not built yet. Move an item into `architecture.md` once it ships.

## AI model choice and paying for AI use

Today every user shares one OpenRouter key and one model (`OPENROUTER_MODEL`, currently `anthropic/claude-sonnet-5.5`), and the only limits are the daily allowances in `src/lib/core/quota.ts` (25 tailorings, 120 fit reviews). Before opening LeoPad to other people:

- **Let each user pick the model**, from a short list LeoPad supports, with the price per review and per tailored application shown next to each. Possibly separate choices for fit reviews (high volume, only LeoPad reads them) and tailoring (what employers see).
- **Limit free use**: a small free allowance per user per day or month, then either stop AI features until the next period or move the user to paid use.
- **Pay as you go**: charge users for what their AI calls actually cost on their chosen model, plus a margin. OpenRouter returns the exact cost of each call (`usage.cost`), so LeoPad can record it per user and per call and bill from that record, for example by prepaid credits that each call draws down.
- **Higher application limits as the paid upgrade**: the free daily application limit stays small. AI reviews already pause while a user's queue of good fits holds 3 days of applications at their limit (`BACKLOG_DAYS` in `src/lib/matching/fits.ts`), so spend tracks what can actually be sent. A user who wants more applications a day buys credits or switches on pay as you go, which raises the limit; the review pace and its cost then rise with it automatically.
- **Bring your own key** as an alternative: a user enters their own OpenRouter key (stored encrypted, like the Gmail app password) and pays OpenRouter directly.

Reference costs (December 2026, OpenRouter list prices, one fit review / one tailored resume and cover letter):

| Model | Fit review | Tailoring |
|---|---|---|
| Claude Sonnet 5.5 | ~$0.02 | ~$0.03–0.04 |
| Grok 4.7 | ~$0.08 (hidden reasoning tokens) | ~$0.08 |
| GPT-5 mini | ~$0.003 | ~$0.006 |

## Other planned stages

From `architecture.md`: Lever and Ashby application forms, then portals that need per-employer accounts (Workday, iCIMS, Taleo), then notifications and interview prep.
