const { z } = require('zod');
const { generateGemini, generateGeminiJson } = require('./geminiGatewayService');

// Values stay as they were written (amounts as text), so a reading that is unsure
// reaches the person checking it instead of being turned into a number here.
const text = z.union([z.string(), z.number(), z.null()]).optional().transform((value) => (value === null || value === undefined ? '' : String(value).trim()));
const diarySchema = z.object({
  date: text,
  opening_balance: text,
  closing_balance: text,
  entries: z.array(z.object({
    time: text, party: text, amount: text, direction: text, book: text, part: text, mode: text, notes: text,
    checked: z.boolean().nullish().transform(Boolean),
    unsure: z.boolean().nullish().transform(Boolean),
  })),
});

const diaryPrompt = (pages, today) => `You are a careful bookkeeping assistant. Read the day book of an Indian office from the attached ${pages > 1 ? `${pages} pictures. They are pages of the SAME day, in order` : 'picture'}.

Return ONLY one JSON object:
{"date":"YYYY-MM-DD","opening_balance":"","closing_balance":"","entries":[{"time":"","party":"","amount":"","direction":"","book":"","part":"1","mode":"","notes":"","checked":false,"unsure":false}]}

Rules:
- date: the date written on the page. Dates are written day first (1/2/27 is 1 February 2027). Today is ${today}. If the year is not written, use the year that makes the date today or the nearest day before today. Empty text if no date is written.
- opening_balance and closing_balance: the cash balance written at the start and at the end (OB, opening, b/f; CB, closing, c/f, balance). Empty text if not written. They are not entries.
- entries: every line with an amount, one entry for each line, from top to bottom. Never skip a line, never join two lines, never repeat one. Totals and balances are not entries.
- party: the name or purpose exactly as written. Do not translate, correct or complete it.
- amount: the digits exactly as written, without the currency sign. Read each digit; do not change an amount to make the totals agree.
- direction: "in" for money received, "out" for money paid. Use the column, heading or sign on the page. On a page with two columns and no heading, the left column (with the opening balance) is received and the right column (with the closing balance) is paid.
- book: "bank" for cheque, UPI, GPay, PhonePe, NEFT or a bank transfer, otherwise "cash".
- Parts of a page: lines drawn across the whole page can divide it. The part with the opening and closing balance is the cash. Below it is one part for each of two bank accounts.
- part: "1" for an entry in the cash part, "2" for the part below it (the first bank), "3" for the lowest part (the second bank). A part can be empty: then the lowest part is still "3". Entries in parts 2 and 3 have book "bank" and mode "bank". The thin printed lines and hours of the diary do not divide the page, and the hours are not entries.
- mode: cash, cheque, upi, neft or bank.
- notes: anything else written on the line (cheque number, remark).
- checked: true only when the line has a tick mark.
- unsure: true when a name, a digit or the direction is hard to read, overwritten or struck out. It is better to say unsure than to guess.`;

/** files: [{ buffer, mimetype }] in the order of the pages. */
async function readDiaryPages(files, { today }) {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not configured');
  const { value } = await generateGeminiJson({
    prompt: diaryPrompt(files.length, today),
    parts: files.map((file) => ({ inlineData: { data: file.buffer.toString('base64'), mimeType: file.mimetype } })),
    model: process.env.GEMINI_TEXT_MODEL || 'gemini-3.8-flash',
    task: 'diary_ocr',
    schema: diarySchema,
  });
  return value;
}

const PAYMENT_PROMPT = `You are a payments assistant. The attached image may be a screenshot of a
UPI / bank transfer payment confirmation (GPay, PhonePe, Paytm, BHIM, a bank
app, etc.), or it may be something else entirely (a photo, a design, a chat
screenshot).

Return ONLY a single JSON object, no markdown, no code fences, with these keys:
- is_payment: true only if the image clearly shows a money transfer / payment
  confirmation with an amount. false for anything else.
- amount: the transferred amount as a plain number (no currency symbol or
  commas). Use null if not a payment.
- reference_id: the UPI transaction id / UTR / reference / order id shown
  (the long digits labelled "UPI transaction ID", "UTR", "Txn ID",
  "Reference"). Empty string if none visible.
- paid_at: the date/time of the payment exactly as shown on screen, or empty
  string if not visible.
- payer_name: the name of the person/account the money was sent FROM, if
  shown. Empty string if not visible.
- payee_name: the name the money was sent TO, if shown. Empty string if not
  visible.
- app: the app or bank the screenshot is from (e.g. "Google Pay", "PhonePe",
  "Paytm", "BHIM", bank name), or empty string.
- status: the payment status word shown (e.g. "Completed", "Success",
  "Paid", "Failed", "Pending"), or empty string.

Rules:
- Respond with ONLY the JSON object, nothing before or after it.
- Never invent a value — use null/empty string when something is not clearly
  visible in the image.`;

// Extracts structured payment details from a screenshot. Returns the raw
// model text (expected to be a JSON object); the caller parses and validates
// it, so a malformed or non-payment response degrades to "skip" rather than
// throwing. Kept separate from the diary CSV path because the prompt, output
// shape and failure handling are all different.
async function extractPaymentFromImage(fileBuffer, mimeType) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const filePart = {
    inlineData: {
      data: fileBuffer.toString('base64'),
      mimeType,
    },
  };

  let result;
  try {
    result = await generateGemini({
      prompt: PAYMENT_PROMPT,
      parts: [filePart],
      model: process.env.GEMINI_TEXT_MODEL || 'gemini-3.8-flash',
      task: 'payment_screenshot',
    });
  } catch (apiErr) {
    const detail = apiErr?.message || String(apiErr);
    throw new Error(`Gemini API error: ${detail}`);
  }

  const text = result.text.trim();
  return text.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim();
}

module.exports = { readDiaryPages, diarySchema, extractPaymentFromImage };
