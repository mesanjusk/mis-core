/**
 * Saves an entry once, however often it is sent.
 *
 * A device that lost the internet cannot know whether its last request arrived,
 * so it sends the entry again with the same `saveKey`. The first one is carried
 * out; the others get the answer of the first. Without a key nothing changes.
 *
 * The key is in the address, not in a header: a new header would be refused by
 * the browser's cross-site check until this server is deployed.
 *
 * Mount after requireAuth: a key belongs to the person who sent it.
 */
const { validate: isUuid } = require('uuid');
const SavedRequest = require('../repositories/savedRequest');
const logger = require('../utils/logger');

// Longer than any save takes. After this the server was stopped halfway.
const SAVING_MS = 2 * 60 * 1000;

const refuse = (res, code, message) => res.status(409).json({ success: false, code, message });

async function saveOnce(req, res, next) {
  const key = req.query?.saveKey;
  if (key === undefined) return next();
  if (typeof key !== 'string' || !isUuid(key)) return res.status(400).json({ success: false, message: 'Invalid save key.' });
  const _id = `${req.user.id}:${key}`;

  try {
    await SavedRequest.create({ _id });
  } catch (error) {
    if (error.code !== 11000) return next(error);
    const earlier = await SavedRequest.findById(_id).lean().catch(() => null);
    if (earlier?.state === 'saved') return res.status(earlier.status).type('json').send(earlier.answer);
    if (!earlier || (earlier.state === 'saving' && Date.now() - new Date(earlier.at).getTime() < SAVING_MS)) {
      return refuse(res, 'SAVE_RUNNING', 'This entry is being saved. Please wait a moment.');
    }
    // Saving it again could enter the money twice, so a person has to look.
    return refuse(res, 'SAVE_UNCLEAR', 'Something went wrong while saving this entry. Check whether it is in MIS, then enter it again or remove it here.');
  }

  const json = res.json.bind(res);
  res.json = (body) => {
    const { statusCode: status } = res;
    let note;
    if (status < 400) note = SavedRequest.updateOne({ _id }, { $set: { state: 'saved', status, answer: JSON.stringify(body) } });
    // Refused: nothing was saved, so the corrected entry may be sent again.
    else if (status < 500) note = SavedRequest.deleteOne({ _id });
    // It broke somewhere, perhaps after the entry was saved.
    else note = SavedRequest.updateOne({ _id }, { $set: { state: 'unclear' } });
    // Noted before the answer leaves, or a quick second try could miss it.
    Promise.resolve(note)
      .catch((error) => logger.error({ err: error.message }, 'The save key could not be noted'))
      .finally(() => json(body));
    return res;
  };
  return next();
}

module.exports = { saveOnce };
