const express = require('express');
const router = express.Router();
const multer = require('multer');
const { requireAuth } = require('../middleware/auth');
const { v4: uuid } = require('uuid');
const { requireAdminOrOwner } = require('../middleware/authorize');
const DiaryDraft = require('../repositories/diaryDraft');
const Transaction = require('../repositories/transaction');
const Customer = require('../repositories/customer');
const BankStatement = require('../repositories/bankStatement');
const logger = require('../utils/logger');
const { resolve: resolveAccount, resolveLedgerEntity, getName: getAccountName } = require('../services/accountRegistry');
const {
  upsertBalancedTransaction,
  reverseAndDeleteTransaction,
} = require('../services/accountingPostingService');
const { readDiaryPages } = require('../services/geminiOcrService');
const { rowsFromCsv, readPages, checkRows, cashCheck, leaveOutSame, officeToday } = require('../services/diaryRows');
const { missingLedgers, missingMessage } = require('../services/ledgerNames');
const { matchParty } = require('../utils/partyNames');
const { parseAmount: toAmt } = require('../utils/money');
const { customerGroupsFor } = require('../utils/listMeanings');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(new Error('Only JPG, PNG, WEBP, HEIC, or PDF files are allowed'));
  },
});

router.use(requireAuth);

// --------------- helpers ---------------

const PAYMENT_MODE_MAP = { cash: 'Cash', cheque: 'Cheque', upi: 'UPI', neft: 'Bank', bank: 'Bank' };


// Match a diary posting against the actual debit/credit journal, not amount alone.
// A single strong match can be linked; multiple matches must be reviewed.
const dayDistance = (a, b) => {
  const x = new Date(a), y = new Date(b);
  if (Number.isNaN(x.getTime()) || Number.isNaN(y.getTime())) return Infinity;
  return Math.abs(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()) -
    Date.UTC(y.getUTCFullYear(), y.getUTCMonth(), y.getUTCDate())) / 86400000;
};
const rounded = (amount) => Math.round(Number(amount || 0) * 100);
function matchesDiaryJournal(txn, entry, ledgerUuid, accountUuid) {
  const amount = rounded(entry.amount);
  if (!(amount > 0)) return false;
  const lines = txn.Journal_entry || [];
  const type = entry.direction === 'in' ? 'Debit' : 'Credit';
  const opposite = entry.direction === 'in' ? 'Credit' : 'Debit';
  return lines.some((line) => String(line.Account_id) === String(ledgerUuid) &&
      line.Type === type && rounded(line.Amount) === amount) &&
    lines.some((line) => String(line.Account_id) === String(accountUuid) &&
      line.Type === opposite && rounded(line.Amount) === amount);
}
async function findExistingDiaryPosting(draft, entry, ledgerUuid, accountUuid, reserved = new Set()) {
  const date = new Date(draft.diary_date);
  const from = new Date(date), to = new Date(date);
  from.setUTCHours(0, 0, 0, 0);
  from.setUTCDate(from.getUTCDate() - (entry.book === 'bank' ? 2 : 0));
  to.setUTCHours(0, 0, 0, 0);
  to.setUTCDate(to.getUTCDate() + (entry.book === 'bank' ? 3 : 1));
  const transactions = await Transaction.find({
    Transaction_date: { $gte: from, $lt: to },
    Total_Debit: { $gte: Number(entry.amount) - 0.005, $lte: Number(entry.amount) + 0.005 },
  }).lean();
  const candidates = transactions.filter((txn) =>
    !reserved.has(String(txn.Transaction_uuid)) &&
    matchesDiaryJournal(txn, entry, ledgerUuid, accountUuid) &&
    dayDistance(txn.Transaction_date, draft.diary_date) <= (entry.book === 'bank' ? 2 : 0));
  if (!candidates.length) return { transaction: null, ambiguous: false };
  const name = String(entry.party || '').trim().toLowerCase();
  const evidence = candidates.filter((txn) =>
    name.length >= 4 && String(txn.Description || '').toLowerCase().includes(name));
  const prioritized = evidence.length ? evidence : candidates;
  // Avoid silently pairing two identical amounts on the same account/day.
  if (prioritized.length !== 1) return { transaction: null, ambiguous: true };
  // A description/party hint or a bank-statement source is necessary to auto-link.
  const selected = prioritized[0];
  const bankOwned = String(selected.Source || '').startsWith('bank_statement');
  if (!evidence.length && !bankOwned) return { transaction: null, ambiguous: true };
  return { transaction: selected, ambiguous: false };
}

// --------------- account suggestion engine ---------------

async function suggestAccountsForEntries(entries) {
  if (!entries.length) return entries;

  const ledgerNames = (await Customer.find({ Customer_name: { $nin: ['', null] } }, { Customer_name: 1 }).lean())
    .map((doc) => doc.Customer_name);

  const results = await DiaryDraft.aggregate([
    { $match: { status: 'confirmed' } },
    { $unwind: '$entries' },
    {
      $match: {
        'entries.entry_status':     'confirmed',
        'entries.account_assigned': { $ne: '' },
        'entries.party': {
          $in: entries.map((e) => new RegExp(`^${e.party.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')),
        },
      },
    },
    {
      $group: {
        _id: {
          party:     { $toLower: '$entries.party' },
          direction: '$entries.direction',
          book:      '$entries.book',
          account:   '$entries.account_assigned',
        },
        count:    { $sum: 1 },
        lastUsed: { $max: '$diary_date' },
      },
    },
    { $sort: { count: -1, lastUsed: -1 } },
  ]);

  const bestAccount = {};
  for (const r of results) {
    const key = `${r._id.party}|${r._id.direction}|${r._id.book}`;
    if (!bestAccount[key]) {
      bestAccount[key] = { account: r._id.account, count: r.count };
    }
  }

  return entries.map((e) => {
    const key = `${e.party.toLowerCase()}|${e.direction}|${e.book}`;
    const historyMatch = bestAccount[key];
    if (historyMatch) {
      return {
        ...e,
        account_assigned:  historyMatch.account,
        auto_suggested:    true,
        suggestion_source: `used ${historyMatch.count}x in past`,
      };
    }
    const nameMatch = matchParty(e.party, ledgerNames);
    if (nameMatch) {
      return {
        ...e,
        account_assigned:  nameMatch.name,
        auto_suggested:    true,
        suggestion_source: nameMatch.exact ? 'party name matches account' : 'party name is close to this account',
      };
    }
    return e;
  });
}

// --------------- routes ---------------

// POST /api/diary/upload-image — reads the photos of one day. Saves nothing: the
// rows come back for a person to check.
router.post('/upload-image', upload.array('file', 6), async (req, res) => {
  try {
    if (!req.files?.length) return res.status(400).json({ success: false, message: 'No file uploaded' });
    const today = officeToday();
    const page = readPages(await readDiaryPages(req.files, { today }), today);
    if (!page.rows.length) {
      return res.status(422).json({ success: false, message: 'No entries could be read. Take the photo again in good light, with the whole page in it.' });
    }
    return res.json({ success: true, result: page });
  } catch (err) {
    logger.error({ err }, 'POST /diary/upload-image');
    const message = err.message?.includes('GEMINI_API_KEY')
      ? 'Gemini API key not configured on server'
      : 'The photo could not be read just now. Please try again, or type the entries.';
    return res.status(500).json({ success: false, message });
  }
});

const dayRange = (day) => {
  const start = new Date(`${day}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { $gte: start, $lt: end };
};

// GET /api/diary/day?date=YYYY-MM-DD — what is already saved for the day, and the
// closing balance of the day book before it, which must be this day's opening.
router.get('/day', async (req, res) => {
  try {
    const day = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(new Date(`${day}T00:00:00.000Z`).getTime())) {
      return res.status(400).json({ success: false, message: 'date query param required (YYYY-MM-DD)' });
    }
    const [existing, before] = await Promise.all([
      DiaryDraft.findOne({ diary_date: dayRange(day) }, { diary_uuid: 1, status: 1, 'entries.entry_uuid': 1 }).lean(),
      DiaryDraft.findOne({ diary_date: { $lt: dayRange(day).$gte } }, { diary_date: 1, closing_balance: 1, closing_balance_known: 1 })
        .sort({ diary_date: -1 }).lean(),
    ]);
    return res.json({ success: true, result: {
      existing: existing ? { diary_uuid: existing.diary_uuid, status: existing.status, entries: existing.entries?.length || 0 } : null,
      previous: before && before.closing_balance_known !== false && before.closing_balance
        ? { date: before.diary_date, closing_balance: before.closing_balance } : null,
    } });
  } catch (err) {
    logger.error({ err }, 'GET /diary/day');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/diary/upload-csv — saves one day as a draft.
// Body: { uploaded_by, date, opening_balance, closing_balance, rows: [...] } from the
// checked page, or { uploaded_by, csv_text }. When a draft of that day exists,
// `existing` says what to do: 'add' or 'replace'.
router.post('/upload-csv', async (req, res) => {
  try {
    const { csv_text, uploaded_by, existing: choice } = req.body;
    if (!uploaded_by || (!csv_text && !Array.isArray(req.body.rows))) {
      return res.status(400).json({ success: false, message: 'uploaded_by and the entries are required' });
    }

    const page = csv_text ? rowsFromCsv(csv_text) : req.body;
    const { day, entries: clean, opening, closing, problems } = checkRows(page, officeToday());
    if (problems.length) {
      return res.status(400).json({ success: false, message: `Nothing was saved. ${problems.slice(0, 5).join(' ')}`, problems });
    }

    const saved = await DiaryDraft.findOne({ diary_date: dayRange(day) });
    if (saved?.status === 'confirmed') {
      return res.status(409).json({ success: false, message: 'Diary for this date is already confirmed and cannot be re-uploaded.' });
    }
    if (saved?.entries?.length && choice !== 'add' && choice !== 'replace') {
      return res.status(409).json({ success: false, code: 'DAY_EXISTS',
        message: `This day already has a draft with ${saved.entries.length} entries.`, result: { diary_uuid: saved.diary_uuid, entries: saved.entries.length } });
    }

    const adding = Boolean(saved?.entries?.length) && choice === 'add';
    const { fresh, left_out } = adding ? leaveOutSame(clean, saved.entries) : { fresh: clean, left_out: 0 };
    const entries = await suggestAccountsForEntries(fresh.map((entry) => ({
      ...entry, entry_uuid: uuid(), account_assigned: '', entry_status: 'draft', transaction_uuid: null,
    })));

    const draft = saved || new DiaryDraft({ diary_uuid: uuid(), diary_date: new Date(`${day}T00:00:00.000Z`) });
    draft.diary_date_key = day;
    draft.status = 'draft';
    draft.uploaded_by = uploaded_by;
    draft.entries = adding ? [...draft.entries, ...entries] : entries;
    // Adding a page keeps the balances already known, unless the page has its own.
    // The first page holds the opening, and the last page the closing.
    if (!adding || (opening !== null && !draft.opening_balance_known)) {
      draft.opening_balance = opening ?? 0;
      draft.opening_balance_known = opening !== null;
    }
    if (!adding || closing !== null) {
      draft.closing_balance = closing ?? 0;
      draft.closing_balance_known = closing !== null;
    }
    await draft.save();
    return res.status(saved ? 200 : 201).json({
      success: true,
      message: `${entries.length} entries saved${left_out ? `; ${left_out} were there already and were left out` : ''}.`,
      left_out,
      check: cashCheck(draft),
      result: draft,
    });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: 'Diary already exists for this date' });
    logger.error({ err }, 'POST /diary/upload-csv');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/diary  — list all, newest first
router.get('/', async (req, res) => {
  try {
    const drafts = await DiaryDraft.find({}, { entries: 0 }).sort({ diary_date: -1 }).lean();
    return res.json({ success: true, result: drafts });
  } catch (err) {
    logger.error({ err }, 'GET /diary');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

async function getCashBankAccounts() {
  const docs = await Customer.find(
    { Customer_group: customerGroupsFor('bank') },
    { Customer_name: 1, Customer_uuid: 1 }
  ).lean();
  const cashDocs = docs.filter((d) => d.Customer_name && /cash/i.test(d.Customer_name));
  const bankDocs = docs.filter((d) => d.Customer_name && !/cash/i.test(d.Customer_name));
  const cashUuids = cashDocs.map((d) => d.Customer_uuid).filter(Boolean);
  const bankUuids = bankDocs.map((d) => d.Customer_uuid).filter(Boolean);
  const cashNames = cashDocs.map((d) => d.Customer_name);
  const bankNames = bankDocs.map((d) => d.Customer_name);
  return {
    cashAccounts: cashUuids,
    cashNames,
    bankAccounts: bankUuids,
    bankNames,
    all: [...cashUuids, ...bankUuids, ...cashNames, ...bankNames],
  };
}

// GET /api/diary/ledger-dates
router.get('/ledger-dates', async (req, res) => {
  try {
    const now = new Date();
    const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const fyStart = new Date(`${fyYear}-04-01T00:00:00.000Z`);

    const { all: targetAccounts } = await getCashBankAccounts();
    if (!targetAccounts.length) {
      return res.json({ success: true, result: [] });
    }

    const dates = await Transaction.aggregate([
      {
        $match: {
          Transaction_date: { $gte: fyStart },
          'Journal_entry.Account_id': { $in: targetAccounts },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$Transaction_date' } },
        },
      },
      { $sort: { _id: -1 } },
    ]);

    return res.json({ success: true, result: dates.map((d) => d._id) });
  } catch (err) {
    logger.error({ err }, 'GET /diary/ledger-dates');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/diary/ledger?date=YYYY-MM-DD
router.get('/ledger', async (req, res) => {
  try {
    const { date } = req.query;
    if (!date) return res.status(400).json({ success: false, message: 'date query param required (YYYY-MM-DD)' });

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd   = new Date(`${date}T23:59:59.999Z`);

    const { cashAccounts, cashNames, bankAccounts, bankNames, all: targetAccounts } = await getCashBankAccounts();

    const txns = await Transaction.find({
      Transaction_date: { $gte: dayStart, $lte: dayEnd },
      'Journal_entry.Account_id': { $in: targetAccounts },
    })
      .sort({ Transaction_id: 1 })
      .lean();

    return res.json({ success: true, result: txns, meta: { cashAccounts, cashNames, bankAccounts, bankNames } });
  } catch (err) {
    logger.error({ err }, 'GET /diary/ledger');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/diary/create — create empty draft (no CSV needed, date optional)
router.post('/create', async (req, res) => {
  try {
    const { uploaded_by, diary_date, opening_balance, closing_balance } = req.body;
    if (!uploaded_by) return res.status(400).json({ success: false, message: 'uploaded_by required' });

    const date = diary_date ? new Date(diary_date) : null;
    if (date && !Number.isFinite(date.getTime())) return res.status(400).json({ success: false, message: 'Invalid diary date' });
    if (date) {
      const day = date.toISOString().slice(0, 10);
      const start = new Date(day + 'T00:00:00.000Z');
      const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
      if (await DiaryDraft.exists({ diary_date: { $gte: start, $lt: end } })) return res.status(409).json({ success: false, message: 'Diary already exists for this date' });
    }
    const draft = new DiaryDraft({
      diary_uuid:      uuid(),
      diary_date:      date,
      ...(date ? { diary_date_key: date.toISOString().slice(0, 10) } : {}),
      status:          'draft',
      uploaded_by,
      opening_balance: toAmt(opening_balance),
      closing_balance: toAmt(closing_balance),
      entries:         [],
    });
    await draft.save();
    return res.status(201).json({ success: true, message: 'Diary draft created', result: draft });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: 'Diary already exists for this date' });
    logger.error({ err }, 'POST /diary/create');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/diary/:uuid
router.get('/:uuid', async (req, res) => {
  try {
    const draft = await DiaryDraft.findOne({ diary_uuid: req.params.uuid }).lean();
    if (!draft) return res.status(404).json({ success: false, message: 'Diary not found' });
    return res.json({ success: true, result: draft });
  } catch (err) {
    logger.error({ err }, 'GET /diary/:uuid');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// PUT /api/diary/:uuid/entry/:entryUuid
router.put('/:uuid/entry/:entryUuid', async (req, res) => {
  try {
    const { account_assigned, entry_status, notes, amount, direction } = req.body;
    const draft = await DiaryDraft.findOne({ diary_uuid: req.params.uuid });
    if (!draft) return res.status(404).json({ success: false, message: 'Diary not found' });
    if (draft.status === 'confirmed') {
      return res.status(400).json({ success: false, message: 'Diary is already confirmed' });
    }

    if (account_assigned) {
      const missing = await missingLedgers([account_assigned]);
      if (missing.length) return res.status(400).json({ success: false, message: missingMessage(missing) });
    }

    const setFields = {};
    if (account_assigned !== undefined) {
      setFields['entries.$[e].account_assigned'] = account_assigned;
      // The id belongs to the name that was there before; it is filled again on save.
      setFields['entries.$[e].account_assigned_uuid'] = '';
      setFields['entries.$[e].account_assigned_name'] = '';
      setFields['entries.$[e].account_assigned_type'] = '';
      setFields['entries.$[e].auto_suggested']    = false;
      setFields['entries.$[e].suggestion_source'] = '';
    }
    if (direction === 'in' || direction === 'out') setFields['entries.$[e].direction'] = direction;
    if (entry_status !== undefined) setFields['entries.$[e].entry_status'] = entry_status;
    if (notes        !== undefined) setFields['entries.$[e].notes']        = notes;
    if (amount       !== undefined) {
      const parsedAmount = Number(amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Amount must be a positive number' });
      }
      setFields['entries.$[e].amount'] = parsedAmount;
    }

    await DiaryDraft.updateOne(
      { diary_uuid: req.params.uuid },
      { $set: setFields },
      { arrayFilters: [{ 'e.entry_uuid': req.params.entryUuid }] }
    );

    const updated = await DiaryDraft.findOne({ diary_uuid: req.params.uuid }).lean();
    return res.json({ success: true, result: updated });
  } catch (err) {
    logger.error({ err }, 'PUT /diary/:uuid/entry/:entryUuid');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/diary/:uuid/entry — add a new entry to a draft diary
router.post('/:uuid/entry', async (req, res) => {
  try {
    const draft = await DiaryDraft.findOne({ diary_uuid: req.params.uuid });
    if (!draft) return res.status(404).json({ success: false, message: 'Diary not found' });
    if (draft.status === 'confirmed') {
      return res.status(400).json({ success: false, message: 'Diary is confirmed. Reopen it first to add entries.' });
    }

    const { party, amount, direction, book, mode, notes } = req.body;
    if (!party || !amount) return res.status(400).json({ success: false, message: 'party and amount are required' });

    const newEntry = {
      entry_uuid:       uuid(),
      time_slot:        '',
      party:            party.trim(),
      amount:           toAmt(amount),
      direction:        direction === 'out' ? 'out' : 'in',
      book:             book === 'bank' ? 'bank' : 'cash',
      mode:             (mode || 'cash').toLowerCase(),
      checked:          false,
      notes:            notes || '',
      account_assigned: '',
      entry_status:     'draft',
      transaction_uuid: null,
    };

    const [enriched] = await suggestAccountsForEntries([newEntry]);
    draft.entries.push(enriched || newEntry);
    draft.markModified('entries');
    await draft.save();
    return res.json({ success: true, result: draft });
  } catch (err) {
    logger.error({ err }, 'POST /diary/:uuid/entry');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// PUT /api/diary/:uuid — update diary metadata (date, balances)
router.put('/:uuid', async (req, res) => {
  try {
    const { diary_date, opening_balance, closing_balance } = req.body;
    const draft = await DiaryDraft.findOne({ diary_uuid: req.params.uuid });
    if (!draft) return res.status(404).json({ success: false, message: 'Diary not found' });

    if (diary_date !== undefined) {
      const date = diary_date ? new Date(diary_date) : null;
      if (date && !Number.isFinite(date.getTime())) return res.status(400).json({ success: false, message: 'Invalid diary date' });
      const newKey = date ? date.toISOString().slice(0, 10) : undefined;
      const oldKey = draft.diary_date ? new Date(draft.diary_date).toISOString().slice(0, 10) : undefined;
      if (newKey !== oldKey && newKey) {
        const start = new Date(newKey + 'T00:00:00.000Z');
        const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
        if (await DiaryDraft.exists({ _id: { $ne: draft._id }, diary_date: { $gte: start, $lt: end } })) return res.status(409).json({ success: false, message: 'Diary already exists for this date' });
      }
      draft.diary_date = date;
      if (newKey !== oldKey) draft.diary_date_key = newKey;
    }
    if (opening_balance !== undefined && opening_balance !== '') {
      draft.opening_balance = toAmt(opening_balance);
      draft.opening_balance_known = true;
    }
    if (closing_balance !== undefined && closing_balance !== '') {
      draft.closing_balance = toAmt(closing_balance);
      draft.closing_balance_known = true;
    }
    await draft.save();
    return res.json({ success: true, result: draft });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: 'Diary already exists for this date' });
    logger.error({ err }, 'PUT /diary/:uuid');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/diary/:uuid/reopen — reopen a confirmed diary for editing
router.post('/:uuid/reopen', async (req, res) => {
  try {
    const draft = await DiaryDraft.findOne({ diary_uuid: req.params.uuid });
    if (!draft) return res.status(404).json({ success: false, message: 'Diary not found' });
    if (draft.status !== 'confirmed') {
      return res.status(400).json({ success: false, message: 'Diary is not confirmed' });
    }
    draft.status = 'draft';
    for (const entry of draft.entries) {
      if (entry.entry_status !== 'confirmed') continue;

      const txnUuid = entry.transaction_uuid;
      if (txnUuid) {
        const postedTxn = await Transaction.findOne({ Transaction_uuid: txnUuid }).lean();
        const isOwned = String(postedTxn?.Source || '') === `diary:${draft.diary_uuid}:${entry.entry_uuid}`;
        if (isOwned) await reverseAndDeleteTransaction({ Transaction_uuid: txnUuid });

        // A bank statement row may have been matched to this diary transaction.
        // Reopening the diary invalidates that confirmation too; keep the match
        // metadata, but clear the financial link so it can be reconfirmed later.
        if (isOwned) await BankStatement.updateMany(
          { 'entries.transaction_uuid': txnUuid },
          {
            $set: {
              'entries.$[e].transaction_uuid': null,
              'entries.$[e].entry_status': 'pending',
            },
          },
          { arrayFilters: [{ 'e.transaction_uuid': txnUuid }] }
        );
      }

      entry.transaction_uuid = null;
      entry.entry_status = 'draft';
    }
    draft.markModified('entries');
    await draft.save();
    return res.json({ success: true, result: draft });
  } catch (err) {
    logger.error({ err }, 'POST /diary/:uuid/reopen');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/diary/:uuid/confirm
router.post('/:uuid/confirm', async (req, res) => {
  try {
    const { confirmed_by, accept_difference, bank_account_uuid } = req.body;
    const draft = await DiaryDraft.findOne({ diary_uuid: req.params.uuid });
    if (!draft) return res.status(404).json({ success: false, message: 'Diary not found' });
    if (draft.status === 'confirmed') {
      return res.status(400).json({ success: false, message: 'Diary is already confirmed' });
    }

    // Everything is checked before anything is posted.
    const open = draft.entries.filter((entry) => entry.entry_status !== 'rejected');
    const without = open.filter((entry) => !entry.account_assigned);
    if (without.length) {
      return res.status(400).json({ success: false, code: 'NO_ACCOUNT',
        message: `${without.length} ${without.length === 1 ? 'entry has' : 'entries have'} no account (${without.slice(0, 3).map((e) => e.party).join(', ')}${without.length > 3 ? '…' : ''}). Choose the account, or reject the entry.` });
    }
    const missing = await missingLedgers(open.map((entry) => entry.account_assigned));
    if (missing.length) return res.status(400).json({ success: false, message: missingMessage(missing) });
    const check = cashCheck(draft);
    if (check.difference && accept_difference !== true) {
      return res.status(409).json({ success: false, code: 'CASH_DIFFERENCE', check,
        message: `The cash does not agree: by the entries the closing balance is ₹${check.expected_closing}, but ₹${draft.closing_balance} is written.` });
    }

    const { cashAccounts, cashNames, bankAccounts } = await getCashBankAccounts();
    const cashUuid = cashAccounts[Math.max(0, cashNames.findIndex((name) => /^\s*cash\s*$/i.test(name)))] || 'Cash';
    if (bank_account_uuid && !bankAccounts.includes(bank_account_uuid)) {
      return res.status(400).json({ success: false, message: 'Choose a bank from the list.' });
    }
    if (!bank_account_uuid && bankAccounts.length > 1 && open.some((entry) => entry.book === 'bank')) {
      return res.status(409).json({ success: false, code: 'CHOOSE_BANK', message: 'Choose which bank the bank entries of this day belong to.' });
    }
    const bankUuid = bank_account_uuid || bankAccounts[0] || 'Bank';

    let created = 0;
    let linked = 0;
    const reserved = new Set();
    // Resolve all matches before writing: ambiguous rows must not cause partial posting.
    const prepared = [];
    for (const entry of draft.entries) {
      if (entry.entry_status === 'rejected') continue;
      if (!entry.account_assigned) continue;

      const ledgerAccountUuid = entry.book === 'bank' ? bankUuid : cashUuid;
      const assignedAcct = await resolveLedgerEntity(entry.account_assigned, { preferCustomer: true });
      if (assignedAcct.name === assignedAcct.uuid) {
        return res.status(400).json({ success: false, message: missingMessage([entry.account_assigned]) });
      }

      const existing = await findExistingDiaryPosting(
        draft, entry, ledgerAccountUuid, assignedAcct.uuid, reserved
      );
      if (existing.ambiguous) {
        return res.status(409).json({ success: false,
          message: `Possible duplicate for ${entry.party} (₹${entry.amount}). Review ledger transactions before confirming the diary.` });
      }
      if (existing.transaction) reserved.add(String(existing.transaction.Transaction_uuid));
      prepared.push({ entry, ledgerAccountUuid, assignedAcct, existing: existing.transaction });
    }
    for (const { entry, ledgerAccountUuid, assignedAcct, existing } of prepared) {
      if (existing) {
        entry.transaction_uuid = existing.Transaction_uuid;
        entry.entry_status = 'confirmed';
        linked++;
        continue;
      }
      const paymentMode = PAYMENT_MODE_MAP[entry.mode] || 'Cash';
      const description = [entry.party, entry.notes].filter(Boolean).join(' - ') || 'Diary entry';
      const source = `diary:${draft.diary_uuid}:${entry.entry_uuid}`;

      const posting = entry.direction === 'in'
        ? await upsertBalancedTransaction({
            amount: entry.amount,
            debitAccount: ledgerAccountUuid,
            creditAccount: assignedAcct.uuid,
            paymentMode,
            description,
            transactionDate: draft.diary_date || new Date(),
            createdBy: confirmed_by || req.user?.userName || 'diary',
            source,
          })
        : await upsertBalancedTransaction({
            amount: entry.amount,
            debitAccount: assignedAcct.uuid,
            creditAccount: ledgerAccountUuid,
            paymentMode,
            description,
            transactionDate: draft.diary_date || new Date(),
            createdBy: confirmed_by || req.user?.userName || 'diary',
            source,
          });

      entry.transaction_uuid = posting.transaction.Transaction_uuid;
      entry.entry_status = 'confirmed';
      created++;
    }

    draft.status = 'confirmed';
    draft.accepted_difference = check.difference || null;
    draft.markModified('entries');
    await draft.save();
    return res.json({ success: true, message: `${created} transaction(s) created/updated; ${linked} existing ledger transaction(s) linked without duplicate posting`, result: draft });
  } catch (err) {
    logger.error({ err }, 'POST /diary/:uuid/confirm');
    return res.status(err?.statusCode || 500).json({ success: false, message: err.message || 'Internal server error' });
  }
});

// DELETE /api/diary/:uuid
router.delete('/:uuid', async (req, res) => {
  try {
    const draft = await DiaryDraft.findOne({ diary_uuid: req.params.uuid });
    if (!draft) return res.status(404).json({ success: false, message: 'Diary not found' });
    if (draft.status === 'confirmed') {
      return res.status(400).json({ success: false, message: 'Cannot delete a confirmed diary' });
    }
    await DiaryDraft.deleteOne({ diary_uuid: req.params.uuid });
    return res.json({ success: true, message: 'Diary draft deleted' });
  } catch (err) {
    logger.error({ err }, 'DELETE /diary/:uuid');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

module.exports = router;

module.exports.matchesDiaryJournal = matchesDiaryJournal;
