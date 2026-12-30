# Ledger groups

The chart of accounts. Every ledger is in one group; the group decides its
nature, normal balance and place in the reports. Nothing is posted to a group.

On screen: **Master → Ledger Groups** (`/accounts/ledger-groups`).

## Data

| Collection | Holds |
|---|---|
| `ledger_groups` | the groups; each points at its parent, to any depth |
| `ledger_group_audits` | who added, changed, moved, switched or deleted what; only ever added to |

`accounts`, `customers` and `customergroups` have a new optional field
`Ledger_group_uuid`. The older `Account_group` text stays as it was.

The group of a customer or vendor is, in this order: its own, the one of its
customer group, else Sundry Debtors or Sundry Creditors by its use.

**Company.** One database is one company. Its id is made once and kept in
`app_settings` (`company_context`); the server reads it there and never takes it
from a request. A new company is set up with `initializeCompany(companyUuid)`.

## Set up

The 28 standard groups are added when the server starts. It adds only what is
missing. Matching older ledgers is a separate step, on the screen (Ledgers
without a group) or here, from `MISBackend/`:

```bash
npm run ledger-groups -- --plan --details
npm run ledger-groups -- --seed
npm run ledger-groups -- --extended
npm run ledger-groups -- --map
```

`--plan` writes nothing. All need `MONGO_URI` and can be run again. `--extended`
adds 25 optional groups (GST, TDS, advances, expense heads, returns). `--map`
places only ledgers whose group is certain; the others are listed for a person.
Back up first: [backup and restore](DATABASE_BACKUP_RESTORE.md).

## Rules

- Name and code are unique in a company; capitals and extra spaces do not count.
- A new group needs a parent, and takes its accounting fields from it.
  `CONTRA` turns the normal balance round (sales returns). `RECLASSIFY`, only
  below assets and liabilities, gives another nature and section (Input GST).
- Codes are given by the server (`2060-01`) and never change.
- A standard group cannot be renamed, moved or deleted. Alias and description can
  change.
- A group cannot go below itself. A move that changes the nature, normal balance
  or statement of ledgers in it is refused.
- A group with subgroups or ledgers cannot be deleted or switched off.
- Ledgers MIS posts to by itself (Cash, Bank, Sales) stay below their standard group.
- Changes run one at a time in a transaction, also with two servers.

## Permissions

Advance → User Permissions. All need `canViewAccounts` too.

| Flag | Allows | Not set means |
|---|---|---|
| `canViewLedgerGroups` | see the groups | yes |
| `canCreateLedgerGroups` | add, standard and optional groups | no |
| `canEditLedgerGroups` | change groups, place ledgers | no |
| `canDeleteLedgerGroups` | delete | no |
| `canChangeLedgerGroupStatus` | switch on and off | no |
| `canExportData` (existing) | export | yes |

The highest admins pass every check. Changes (PUT, PATCH, DELETE) by others go
through edit approval as in all masters: the answer is 202 with `pendingApproval`.

## API

All below `/api/ledger-groups`, with a login. Answers are
`{ success: true, result }`, errors `{ success: false, message }`.

| Call | Does |
|---|---|
| `GET /` | list. `search, page, limit (≤500), sort_by, sort_order, parent_group_id, account_nature, financial_statement, group_type=primary\|subgroup, origin=system\|custom, is_active`; also returns `pagination` |
| `GET /tree?active_only` | nested groups with `child_count` and `ledger_count` |
| `GET /dropdown?under=<code>&include_inactive` | flat, in tree order, with `path` and `depth` |
| `GET /:id`, `/:id/children`, `/:id/ancestors`, `/:id/descendants` | one group and its relatives |
| `POST /` | add: `group_name, parent_group_id`, and optional `group_code, alias, description, display_order, is_active, classification_mode, account_nature, reporting_section` |
| `PUT /:id` | change the same fields, except `group_code` and `is_active` |
| `PATCH /:id/status` | `{ is_active }` |
| `DELETE /:id` | delete an unused custom group |
| `POST /initialize`, `POST /extended-template` | add missing groups; returns `created, existing, conflicts` |
| `GET /ledger-mapping`, `PUT /ledger-mapping` | see, and save the certain, matches of older ledgers |
| `PATCH /ledgers/:ledgerId` | `{ ledger_group_id }` puts one ledger in a group |

Nature and section are accepted only with `RECLASSIFY`. Unknown fields are refused.

## Use it in code

- Find a group by code, never by name: `CODES` in `constants/ledgerGroups.js`.
- `ledgerGroupService`: `descendantIds`, `ancestorIds`, `rootOf`, `pathOf`,
  `belongsToSystemGroup`, `byStatement`, `effectiveClassification`.
- `ledgerGroupLedgerService`: `ledgerIdsUnder` (all ledgers below a group),
  `ledgerCategory` (is it a bank, cash, debtor), `groupBalances` (totals rolled
  up to parents), `presentation` (the side a bank, branch or suspense balance is shown on).

The present Trial Balance, Profit & Loss and Balance Sheet do not use the groups yet.

## Create Ledger

`/addCustomer` (the old Add Customer / Party page) creates any ledger: a name and the group it is under. The group decides the rest.

| Under | Kept in | Fields |
| --- | --- | --- |
| Sundry Debtors | `Customers`, a customer | contact, address, GSTIN, PAN, customer group, tags |
| Sundry Creditors | `Customers`, a supplier | the same, stages, bank details |
| Bank Accounts, Bank OD | `Customers`, our own account | bank details |
| Cash-in-Hand | `Customers`, our own cash | none |
| any other group | `Accounts` | name and alias |

- `GET /api/ledgers/form` lists the groups the user may use; `POST /api/ledgers` creates the ledger (`services/ledgerService.js`).
- Whoever may add customers may add parties, cash and bank. Other ledgers need an admin, or the right to edit ledger groups together with the right to see accounts.
- A name is used once, over parties and accounts, whatever its capitals and spaces.
- An opening balance is posted against Opening Balance Equity. If only that fails, the ledger stays and the screen says so.
- PAN and bank details are left out of the customer lists; they are only on the party itself (`GET /api/customers/:id`).
- Receipt, Payment and Day Book offer these accounts beside the parties, for users who may see accounts. Accounts MIS posts to by itself are not offered.
