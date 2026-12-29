// POST /api/excel-upload  { customers, items, prices, openingDate, save }
// Without save it only checks. The page then sends the good rows in small parts.
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireAdminOrOwner } = require('../middleware/authorize');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { excelUpload, MAX_ROWS } = require('../services/excelUploadService');

const router = express.Router();
router.use(requireAuth, requireAdminOrOwner);

router.post('/', asyncHandler(async (req, res) => {
  const { customers = [], items = [], prices = [], openingDate, save } = req.body || {};
  for (const rows of [customers, items, prices]) {
    if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw new AppError(`Use at most ${MAX_ROWS} rows in one sheet.`, 400);
  }
  const date = new Date(`${openingDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(openingDate)) || Number.isNaN(date.getTime())) throw new AppError('Choose the opening balance date.', 400);
  const result = await excelUpload({
    customers, items, prices, openingDate: date, save: save === true, createdBy: req.user?.userName || 'system',
  });
  res.json({ success: true, result });
}));

module.exports = router;
