// Stops or restarts scheduled applications for every user on one database. Use it the moment a bug
// is found that could send a wrong application: pause first, then fix.
//   node --env-file=.env.prod scripts/pause.mjs on     # pause for 7 days (users see "Paused" and can resume)
//   node --env-file=.env.prod scripts/pause.mjs off    # resume
import pg from "pg";

const action = process.argv[2];
const url = process.env.DATABASE_URL?.trim();
if (!url || (action !== "on" && action !== "off")) {
  console.error("Usage: node --env-file=<env file> scripts/pause.mjs on|off");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const { rowCount } = await client.query(
    action === "on"
      ? "update apply_settings set paused_until = now() + interval '7 days' where enabled"
      : "update apply_settings set paused_until = null where paused_until is not null",
  );
  console.log(`pause ${action}: ${rowCount} ${rowCount === 1 ? "user" : "users"}`);
} finally {
  await client.end();
}
