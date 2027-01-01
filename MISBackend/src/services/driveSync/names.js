// Reading a design file's name: "E17 Rahul Shah Wedding Invitation 13 x 19 = 25 300gsm.cdr".

// Words that say what the work is, not whose it is.
const TRADE = "computer computers education educational institute school college academy classes hotel medical center centre shop store sales".split(" ");
const WORK = new Set(`wedding marriage reception invitation engagement birthday card cards visiting vc id i letter pad head lp envelope envelop envolop certificate pamphlet pomplate pomplet leaflet flyer poster banner flex board
medal memento momento trophy sticker stickers label tag tags book booklet brochure calendar calender logo qr code list name names menu bill receipt design designs round photo frame back front side page final new old sample
acrylic letterpad print printing copy copies qty size gsm with matt matte gloss glossy lamination laminate cover sheet sheets file work sangeet itinerary`.split(/\s+/));
const COMMON = new Set([...TRADE, ...WORK]);
const SKIP = new Set(["mkcl", "the", "and", "of", "for", "x", "shri", "shree", "mr", "mrs", "dr", "adv"]);

const words = (value) => String(value || "").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1 && !/^\d+$/.test(w) && !SKIP.has(w));
const nameWords = (value) => [...new Set(words(value).filter((w) => !COMMON.has(w)))];

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** The same word, also with a letter wrong: Saraswati, Sarswati. */
const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && distance(a, b) <= (Math.min(a.length, b.length) >= 9 ? 2 : 1));
const has = (list, word) => list.some((w) => sameWord(w, word));
const shared = (a, b) => a.filter((w) => has(b, w)).length;

function readName(fileName) {
  const ext = /\.[a-z0-9]{1,5}$/i.exec(String(fileName))?.[0] || "";
  const base = String(fileName).slice(0, ext ? -ext.length : undefined).trim();
  let number = 0, enquiry = false, rest = base;
  const m = /^(E\s*-?\s*)?0*(\d{1,6})(?=[\s_.-]|$)[\s_.-]*(.*)$/i.exec(base);
  // "8 x 12 design" starts with a size, not with a number.
  if (m && !/^[x×*]\s*\d/i.test(m[3])) { enquiry = Boolean(m[1]); number = Number(m[2]); rest = m[3].trim(); }
  const at = /\d+(?:\.\d+)?\s*[x×*]\s*\d/i.exec(rest)?.index ?? rest.search(/\bqty\b/i);
  const title = (at > 0 ? rest.slice(0, at) : rest).replace(/[\s=_-]+/g, " ").trim();
  const details = at >= 0 ? rest.slice(at).replace(/\s+/g, " ").trim() : "";
  const quantity = Number(/=\s*(\d+)/.exec(details)?.[1] || /\bqty\b\D{0,3}(\d+)/i.exec(details)?.[1] || 0);
  return { ext, number, enquiry, rest, title: title || rest, details, quantity, blank: !rest, key: `${number}|${words(title || rest).join(" ")}` };
}

module.exports = { readName, words, nameWords, sameWord, has, shared, WORK };
