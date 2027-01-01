// POST /api/excel-upload  { customers, items, prices, orders, openingDate, save }
// Without save it only checks. The page then sends the good rows in small parts.
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireAdminOrOwner } = require('../middleware/authorize');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { isTestMode } = require('../utils/testMode');
const { bringOldCustomers } = require('../services/oldCustomersService');
const { excelUpload, MAX_ROWS } = require('../services/excelUploadService');

const router = express.Router();
router.use(requireAuth, requireAdminOrOwner);

router.post('/', asyncHandler(async (req, res) => {
  const { customers = [], items = [], prices = [], orders = [], openingDate, save } = req.body || {};
  for (const rows of [customers, items, prices, orders]) {
    if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw new AppError(`Use at most ${MAX_ROWS} rows in one sheet.`, 400);
  }
  const date = new Date(`${openingDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(openingDate)) || Number.isNaN(date.getTime())) throw new AppError('Choose the opening balance date.', 400);
  const result = await excelUpload({
    customers, items, prices, orders, openingDate: date, save: save === true, createdBy: req.user?.userName || 'system',
  });
  // Orders entered while testing are removed when the MIS goes live; the page says so.
  res.json({ success: true, result: { ...result, testing: isTestMode() } });
}));

// The customers and vendors of the old MIS. Without save it only shows what would happen.
router.post('/old-customers', asyncHandler(async (req, res) => {
  res.json({ success: true, result: await bringOldCustomers({ save: req.body?.save === true }) });
}));

module.exports = router;
