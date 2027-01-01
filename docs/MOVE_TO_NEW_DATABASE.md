# Move to the new database

> **Decided on 29 December: the new database starts fresh.** It was emptied with
> `COPY_ON_START=fresh:start1`; only the staff logins and the website's own login stay.
> No old customers, orders, accounts or products are copied, on 1 January either. The
> copy tool now refuses this database. The copy steps below are kept for reference only;
> the parts about the website's settings and about switching the servers still apply.
> The old MIS stays available for old records.

## Customers of the old MIS (1 January)

Only the customers and vendors come along, without balances or old entries. Admin opens
**Excel Upload > Customers of the old MIS**: first it shows every name with its ledger group,
then it adds them. Customers go under Sundry Debtors, vendors under Sundry Creditors. It can
run again; nobody is added twice. The server needs `OLD_MONGO_URI` for this, which is only
read. Remove it afterwards. Open orders and enquiries come from the Orders sheet of the
upload file and keep their numbers. Do that **after** going live: going live removes orders.

## Testing and going live

Admin > Test and go live does both. While testing, the new MIS has its own database, uses
only Google Drive folders it made itself, and sends WhatsApp only to the test numbers.
**Remove test data and go live** clears what was entered, starts all numbers from 1 and ends
test mode; the server restarts for it. `TEST_MODE=true` stays set on the server: it marks
the new MIS, and the database remembers that it is live.

## Simplest way: from the trial server

No address leaves Render. On the trial service (`mis-core`, with `TEST_MODE=true`)
add `OLD_MONGO_URI`, then set `COPY_ON_START` and deploy:

| `COPY_ON_START` | What it does |
|---|---|
| `plan` / `check` | Writes nothing: lists what will be copied / compares. |
| `copy:NAME` / `recopy:NAME` | Fill / replace the database in `MONGO_URI`. |
| `recopy-mis:NAME` | Replace the MIS records, keep the website's `web_…` ones. |

The log lines start with `[copy]`. NAME is any word; the same NAME never copies twice,
so a restart is safe. Remove both settings when finished.

**If sanjusk.in moves before the MIS:** suspend sanjusk.in, make a full `recopy`, switch
its settings (see "The website"), resume. From then on use only `recopy-mis`; a full
`recopy` would erase new website orders. Until the MIS moves too, website orders wait in
the new database and price or design changes in the old MIS do not show on the website.

## From GitHub

The copy can also run from GitHub: **Actions → Copy database → Run workflow**. It only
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
4. Move sanjusk.in as described under "The website" below, then resume it.
5. Connect the existing Vercel project to this repository (root `MISFrontend`).
6. Sign in at `/admin-login`, open an old order, a ledger and a design file, and create one order.
   Its number must follow the last old one. Place a test order on sanjusk.in; it must
   show in the MIS Orders list within a minute.
7. Delete the two GitHub secrets and the trial Render service.

**From the first new entry, do not run `recopy` again: it would erase it.** The
workflow asks for the word `REPLACE` for this reason.

## If the old MIS is kept for old entries

The old MIS (`sbsgondia.vercel.app`, repository `MIS-Both-`, its own server and database) can
stay as it is, for old records only. Since 31 December `dash.sanjusk.in` is
the new MIS, and every address of this repository uses the new server. The old server must list
`https://sbsgondia.vercel.app` in `ALLOWED_ORIGINS`, or nobody can sign in to the old site. In
that case skip steps 2, 3 and 5 above, and from the first day of new entries turn off in the
old MIS whatever sends messages by itself, so customers do not get the same message twice.

## Indexes

The server builds missing indexes by itself each time it starts, and never removes one.
Look in its log for `Database indexes checked`. A line `Some database indexes could not
be created` with the reason `duplicate records` names the list that holds duplicates.

## The website (sanjusk.in)

Its code does not change. On the server that runs `Sanju-SK-Live`, change these
settings together, then redeploy:

| Setting | New value |
|---|---|
| `MONGODB_URI` | the new cluster's address, with a user that can read and write |
| `SK_DATABASE_NAME` | the new database name, e.g. `MIS_CORE` |
| `MIS_DATABASE_URI` | the new cluster's address **with the database name in it** |
| `SK_COPY_SOURCE_URI` | delete it, if it is there; that old one-time copy is finished |

Leave everything else as it is, above all `SK_COLLECTION_PREFIX=web_` and
`MIS_CATALOGUE_ENABLED=1`. `SK_DATABASE_NAME` wins over the name in `MONGODB_URI`: if it
keeps the old name, the website opens an empty database on the new cluster.

Do this only after a green copy made while sanjusk.in was suspended. Before that the new
database is incomplete. After it, never run a full `recopy`.

Afterwards `https://www.sanjusk.in/api/health` must say `"database":"ready"`, the shop
must show products and prices, a customer must be able to sign in, and a test order
must reach the MIS.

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
