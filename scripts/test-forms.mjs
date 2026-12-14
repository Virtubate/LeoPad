// Fills real application forms in a local browser without submitting (see tests/live/forms.test.ts).
//   npm run test:forms -- greenhouse:reddit:8359289 lever:veeva:<id>
import { spawnSync } from "node:child_process";

const jobs = process.argv.slice(2);
if (!jobs.length) {
  console.error("Give one or more job keys, for example: npm run test:forms -- greenhouse:reddit:8359289");
  process.exit(1);
}
const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/live/forms.test.ts", "--silent=false"], {
  stdio: "inherit",
  env: { ...process.env, LEOPAD_FORMS: jobs.join(",") },
});
process.exit(run.status ?? 1);
