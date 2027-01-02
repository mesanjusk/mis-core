# MIS

The business system for a printing and design agency: orders, design files,
production, accounts, customers, WhatsApp and staff.

| Folder | What it is | Runs on |
|---|---|---|
| `MISBackend/` | Node + Express API, MongoDB (Mongoose), Socket.IO | Render |
| `MISFrontend/` | React + Vite + MUI | Vercel |
| `tools/` | Windows local-file opener, Android wrapper | staff devices |
| `docs/` | [Ledger groups](docs/LEDGER_GROUPS.md), [Move to the new database](docs/MOVE_TO_NEW_DATABASE.md), [backup and restore](docs/DATABASE_BACKUP_RESTORE.md) | |

## Run it locally

Node 22 and a MongoDB are needed.

```bash
cd MISBackend
cp .env.example .env      # set MONGO_URI and ACCESS_TOKEN_SECRET
npm ci && npm run dev     # http://localhost:5000

cd ../MISFrontend         # in a second terminal
npm ci && npm run dev
```

Never point a local `MONGO_URI` at the live database: a development server
changes indexes when it starts, and sends real WhatsApp messages.

## Check a change

```bash
cd MISBackend  && npm run lint:syntax && npm test
cd MISFrontend && npm run lint && npm test && npm run build
```

CI runs the same checks. Backend tests download a temporary MongoDB the first time.

## Where things are

- `MISBackend/src/routes` — HTTP endpoints, mounted in `src/index.js`
- `MISBackend/src/services` — business rules
- `MISBackend/src/repositories` — Mongoose models, one per collection
- `MISBackend/src/validation` — request checks for orders, transactions, customers
- `MISFrontend/src/Pages`, `src/Reports`, `src/Components` — screens and widgets

**Accounting rule:** post through `accountingPostingService.js`. Writes that must
succeed or fail together go inside `atomically()` (`src/utils/atomically.js`).

## Without internet

MIS opens and works without internet on a device where it was opened before.

- `MISFrontend/sw.template.js` keeps the app files; `src/offline/copies.js` keeps the last
  answer of every page in IndexedDB. Signing out removes these copies.
- New orders, enquiries, receipts, payments and tasks are kept in an outbox
  (`src/offline/outbox.js`) and sent when the server answers again. To allow it for
  another **new** entry: pass `offlineSave: 'what it is'` to axios, handle
  `error.savedOffline`, and put `saveOnce` on its route, so that it is saved once.
- Changing or deleting something needs the internet, so nobody's newer work is undone.

## Operations

- `GET /` — the process is up. `GET /ready` — the database answers too (200 or 503).
- `JWT_EXPIRY` sets how long an admin's or a phone's login lasts (default `30d`). An office PC stays signed in.
- There is no staff password login. Admins sign in at `/admin-login`. Office PCs are added in Admin → Office PCs and
  signed in once by a link. Staff phones get an attendance link in Admin → Attendance QR, which opens attendance only.
- `TEST_MODE=true` is for a trial copy: no automatic jobs, no WhatsApp or email,
  no Drive changes. Never set it on the live service.
