// Finds the ledger a written name belongs to. Day book pages and bank narrations
// spell names loosely ("Mr RAMES", "ramesh k."), so a close name is offered only
// when exactly one ledger fits; anything else is left for a person to choose.
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'm', 's', 'shri', 'smt', 'sri', 'ji', 'the']);

const words = (value) => String(value || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').split(' ').filter(Boolean);
const nameWords = (value) => {
  const all = words(value);
  const kept = all.filter((word) => !TITLES.has(word));
  return kept.length ? kept : all;
};
const nameKey = (value) => nameWords(value).join('');

// How many letters differ, counted no further than `limit`.
function lettersApart(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length];
}

// A bank cuts names short, often at 8 letters: "ASHA PAT" is the start of "Asha Patil".
function cutShort(written, full, wordCount) {
  return written.length >= (wordCount > 1 ? 6 : 8) && full.length > written.length && full.startsWith(written);
}

/** names: string[]. Returns { name, exact } or null when none, or more than one, fits. */
function matchParty(written, names) {
  const key = nameKey(written);
  if (key.length < 3) return null;
  const same = names.filter((name) => nameKey(name) === key);
  if (same.length) return same.length === 1 ? { name: same[0], exact: true } : null;
  if (/\d/.test(key)) return null;
  const limit = key.length >= 11 ? 2 : key.length >= 7 ? 1 : 0;
  const close = names.filter((name) => {
    const other = nameKey(name);
    return other.length >= 3 && (cutShort(key, other, nameWords(written).length) || (limit && lettersApart(key, other, limit) <= limit));
  });
  return close.length === 1 ? { name: close[0], exact: false } : null;
}

module.exports = { matchParty, nameKey, nameWords };
