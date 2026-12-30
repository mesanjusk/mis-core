const { v4: uuid } = require('uuid');
const Transaction = require('../repositories/transaction');
const { replaceOpeningBalance } = require('./openingBalancePostingService');
const { resolve: resolveAccount } = require('./accountRegistry');
const transactionNumber = require('./transactionNumberService');

const OPENING_BALANCE_SOURCE = 'opening:balance';

// Helper: compute default FY start date (April 1)
function fyStartDate() {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return new Date(`${year}-04-01`);
}

const postCustomerOpeningBalance = ({ customerUuid, customerName, ...rest }) =>
  postOpeningBalance({ ledgerUuid: customerUuid, ledgerName: customerName, ...rest });

// Post (or replace) the opening balance of a ledger. `party`: false for an
// account, whose entry then names no customer.
async function postOpeningBalance({ ledgerUuid: customerUuid, ledgerName: customerName, amount, side, date, createdBy, party = true }) {
  // Delete any existing opening-balance posting for this customer before
  // re-posting. Older rows did not always store Transaction.Customer_uuid, so
  // journal ownership is also checked. This prevents a customer edit from
  // creating a second opening balance beside a legacy row.
  const existing = await Transaction.find({
    $or: [
      { Source: OPENING_BALANCE_SOURCE, Customer_uuid: customerUuid },
      { Source: OPENING_BALANCE_SOURCE, 'Journal_entry.Account_id': customerUuid },
      {
        Description: `Opening balance — ${customerName}`,
        'Journal_entry.Account_id': customerUuid,
      },
    ],
  }).lean();

  if (!amount || amount <= 0) {
    await replaceOpeningBalance({ existing });
    return;
  }

  // The same other side as the Opening Balance screens; made on first use.
  const contraAcct = await resolveAccount('Opening Balance Equity');
  const txnDate = date ? new Date(date) : fyStartDate();

  const customerLine = { Account_id: customerUuid, Account_name: customerName, Type: side === 'debit' ? 'Debit' : 'Credit', Amount: amount };
  const contraLine   = { Account_id: contraAcct.uuid, Account_name: contraAcct.name, Type: side === 'debit' ? 'Credit' : 'Debit', Amount: amount };
  const Journal_entry = side === 'debit' ? [customerLine, contraLine] : [contraLine, customerLine];

  const nextId = await transactionNumber.allocate();

  return replaceOpeningBalance({ existing, replacement: {
    Transaction_uuid: uuid(),
    Transaction_id: nextId,
    Transaction_date: txnDate,
    Description: `Opening balance — ${customerName}`,
    Total_Debit: amount,
    Total_Credit: amount,
    Payment_mode: 'Journal',
    Created_by: createdBy || 'system',
    Journal_entry,
    ...(party ? { Customer_uuid: customerUuid } : {}),
    Source: OPENING_BALANCE_SOURCE,
  } });
}

module.exports = { OPENING_BALANCE_SOURCE, postOpeningBalance, postCustomerOpeningBalance };
