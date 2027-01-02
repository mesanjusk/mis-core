// One day of the Day Book: read from photos, and saved as a draft. Used by the Day
// Book Entry page and by the Day Book task on the attendance page.
const { v4: uuid } = require('uuid');
const DiaryDraft = require('../repositories/diaryDraft');
const Customer = require('../repositories/customer');
const { AppSetting } = require('../repositories/appSetting');
const { readDiaryPages } = require('./geminiOcrService');
const { readPages, checkRows, cashCheck, leaveOutSame, officeToday } = require('./diaryRows');
const { matchParty } = require('../utils/partyNames');

const refuse = (status, message, more) => Object.assign(new Error(message), { status, more });

const dayRange = (day) => {
  const start = new Date(`${day}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { $gte: start, $lt: end };
};

/** Suggests the ledger of each entry from earlier days, or from its name. */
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

// The account of bank 1 and bank 2, as chosen when a day was last confirmed.
const BANKS = 'day-book-banks';
async function dayBookBanks() {
  const saved = (await AppSetting.getSetting(BANKS, {})) || {};
  const docs = await Customer.find({ Customer_uuid: { $in: [saved[1], saved[2]].filter(Boolean) } }).select('Customer_uuid Customer_name').lean();
  return Object.fromEntries([1, 2].map((no) => [no, docs.find((d) => d.Customer_uuid === saved[no])])
    .filter(([, doc]) => doc).map(([no, doc]) => [no, { uuid: doc.Customer_uuid, name: doc.Customer_name }]));
}
const keepBanks = async (chosen) => AppSetting.upsertSetting({
  key: BANKS, value: { ...(await AppSetting.getSetting(BANKS, {})), ...chosen }, description: 'The accounts of the two banks on a Day Book page',
});

/** The entries on the photos of one day, for a person to check. Saves nothing. */
async function readDay(files) {
  const today = officeToday();
  const page = readPages(await readDiaryPages(files, { today }), today);
  if (!page.rows.length) throw refuse(422, 'No entries could be read. Take the photo again in good light, with the whole page in it.');
  return { ...page, banks: await dayBookBanks() };
}

/** Saves a checked page as the draft of its day. When the day has a draft, `choice` is 'add' or 'replace'. */
async function saveDay({ page, uploadedBy, choice }) {
  const { day, entries: clean, opening, closing, problems } = checkRows(page, officeToday());
  if (problems.length) throw refuse(400, `Nothing was saved. ${problems.slice(0, 5).join(' ')}`, { problems });

  const saved = await DiaryDraft.findOne({ diary_date: dayRange(day) });
  if (saved?.status === 'confirmed') throw refuse(409, 'Diary for this date is already confirmed and cannot be re-uploaded.');
  if (saved?.entries?.length && choice !== 'add' && choice !== 'replace') {
    throw refuse(409, `This day already has a draft with ${saved.entries.length} entries.`, { code: 'DAY_EXISTS', result: { diary_uuid: saved.diary_uuid, entries: saved.entries.length } });
  }

  const adding = Boolean(saved?.entries?.length) && choice === 'add';
  const { fresh, left_out } = adding ? leaveOutSame(clean, saved.entries) : { fresh: clean, left_out: 0 };
  const entries = await suggestAccountsForEntries(fresh.map((entry) => ({
    ...entry, entry_uuid: uuid(), account_assigned: '', entry_status: 'draft', transaction_uuid: null,
  })));

  const draft = saved || new DiaryDraft({ diary_uuid: uuid(), diary_date: new Date(`${day}T00:00:00.000Z`) });
  draft.diary_date_key = day;
  draft.status = 'draft';
  draft.uploaded_by = uploadedBy;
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
  return {
    isNew: !saved,
    message: `${entries.length} entries saved${left_out ? `; ${left_out} were there already and were left out` : ''}.`,
    left_out,
    check: cashCheck(draft),
    result: draft,
  };
}

module.exports = { dayBookBanks, keepBanks, readDay, saveDay, dayRange, suggestAccountsForEntries };
