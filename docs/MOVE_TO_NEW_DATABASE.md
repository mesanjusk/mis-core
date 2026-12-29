# Move to the new database

The copy runs from GitHub: **Actions → Copy database → Run workflow**. It only
reads the old database and never changes it.

**sanjusk.in moves on the same day.** The website and the MIS share one database, and
the MIS picks up website orders from it. Both must open the same database, or website
orders stop reaching the MIS.

## Once, before the first copy

1. Create a **new cluster** in MongoDB Atlas (the old one is at its limit of
   collections). Under Network Access allow `0.0.0.0/0`, as Render needs.
2. In the new cluster add a database user. In the old cluster add a second user
   with the role **Only read any database**.
3. In this repository open **Settings → Secrets and variables → Actions** and add:
   - `OLD_MONGO_URI` — the old address, with the read-only user
   - `NEW_MONGO_URI` — the new address, with the new database name in it, e.g.
     `mongodb+srv://USER:PASSWORD@HOST/MIS_CORE`

Never put these addresses in a chat, a file or a commit.

## The choices in "Run workflow"

| Choice | What it does |
|---|---|
| `plan` | Lists what will be copied and what stays behind. Writes nothing. |
| `copy` | Fills the empty new database and compares every record. |
| `recopy` | Empties the new database this tool filled, copies again, compares. |
| `check` | Only compares old and new. |

A copy is good when the run is green and every line says `same`.

## Trial (31 December)

1. Run `plan`, then `copy`. If the old MIS is in use, a few busy collections may
   say `DIFFERENT`; that is expected in a trial.
2. Start a separate Render service from this repository with the same variables as
   the live one, except `MONGO_URI` (the new address) and **`TEST_MODE=true`**.
3. Compare Trial Balance, customer and vendor balances and the last order number
   with the old MIS. Use only the new trial address; leave sanjusk.in as it is.

The run says `same` or `DIFFERENT` without figures, because others may be able to read
its log.

## Final move (1 January)

1. Ask everyone to stop using the MIS. **Suspend the old MIS service and the
   sanjusk.in server** so nothing changes during the copy.
2. Run `recopy`. It must be green, with every line `same`.
3. On the existing Render service, connect this repository, set `MONGO_URI` to the
   new address, make sure `TEST_MODE` is not `true`, and resume. The web address
   stays the same, so Google sign-in, WhatsApp and the website keep working.
4. In the sanjusk.in server settings put the same new database address, then resume it.
5. Connect the existing Vercel project to this repository (root `MISFrontend`).
6. Sign in, open an old order, a ledger and a design file, and create one order.
   Its number must follow the last old one. Place a test order on sanjusk.in; it must
   show in the MIS Orders list within a minute.
7. Delete the two GitHub secrets and the trial Render service.

**From the first new entry, do not run `recopy` again: it would erase it.** The
workflow asks for the word `REPLACE` for this reason.

## Keeping the server awake

A free Render service sleeps after 15 minutes without visits, and then the daily
messages and automatic jobs do not run. Today a workflow in the **old** repository
visits it every 12 minutes. That is not repeated here: a private repository has a
limited number of free workflow minutes and this would use them all. GitHub also
stops such schedules in a public repository after 60 days without a commit. So
before archiving the old repository, and in any case by the end of February, move to
a paid Render plan or a free uptime monitor that opens the server's address every
10 minutes.

## If something is wrong

Before new entries are made: suspend both services, put back the old repository and
the old `MONGO_URI` in both, and resume. The old database is unchanged.

Keep the old cluster as a backup; do not delete it.
