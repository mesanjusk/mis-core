// Reads the office's own folders:
//   0 Today / 1.New Design … 7.Approval / files
//   1 Month / 01 Jan 2027 / 02.01.2027 / Final | Printing / files
const { isBackupFile, folderStageNumber } = require("../designFiles/fileHelpers");

const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";
const PARTS = 25;
const DAYS_BACK = 45;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Everything directly in these folders. */
async function childrenOf(drive, ids) {
  const found = [];
  for (let i = 0; i < ids.length; i += PARTS) {
    const part = ids.slice(i, i + PARTS);
    let pageToken;
    do {
      const { data } = await drive.files.list({
        q: `(${part.map((id) => `'${id}' in parents`).join(" or ")}) and trashed = false`,
        fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,parents,createdTime,modifiedTime,webViewLink,size,appProperties)",
        pageSize: 1000, pageToken, supportsAllDrives: true, includeItemsFromAllDrives: true,
      });
      if (data.incompleteSearch) throw new Error("Google Drive gave an incomplete list.");
      for (const f of data.files || []) found.push({ ...f, parent: f.parents?.find((p) => part.includes(p)) || "" });
      pageToken = data.nextPageToken;
    } while (pageToken);
  }
  return found;
}

const isFolder = (f) => f.mimeType === FOLDER;
const isWork = (f) => !isFolder(f) && f.mimeType !== SHORTCUT && !isBackupFile(f.name) && !/^new coreldraw/i.test(f.name);

/** "02.01.2027" as 2027-01-02, else "". */
function dayOf(name) {
  const m = /^\s*(\d{1,2})[.\-_ ](\d{1,2})[.\-_ ](\d{4})\b/.exec(name);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}
/** "01 Jan 2027" or "04 April 2026" as 2027-01, else "". */
function monthOf(name) {
  const m = /([a-z]{3})[a-z]*\D+(\d{4})/i.exec(name), at = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return at < 0 ? "" : `${m[2]}-${String(at + 1).padStart(2, "0")}`;
}

async function readFolders(drive, { daily, archive, from, now = new Date() }) {
  const files = [];
  const stages = (await childrenOf(drive, [daily])).filter((f) => isFolder(f) && folderStageNumber(f.name) >= 1 && folderStageNumber(f.name) <= 7);
  const add = (list, place) => list.filter(isWork).forEach((f) => files.push({ id: f.id, name: f.name, link: f.webViewLink || "", createdTime: f.createdTime, modifiedTime: f.modifiedTime, ...place(f) }));
  if (stages.length) {
    const stageOf = new Map(stages.map((s) => [s.id, s]));
    add(await childrenOf(drive, [...stageOf.keys()]), (f) => {
      const stage = stageOf.get(f.parent);
      return { area: "today", kind: folderStageNumber(stage.name) === 6 ? "print" : "design", folder: stage.name };
    });
  }

  const back = new Date(now.getTime() - DAYS_BACK * 86400000).toISOString().slice(0, 10);
  const first = from > back ? from : back;
  const days = new Map(), months = [];
  for (const f of (await childrenOf(drive, [archive])).filter(isFolder)) {
    if (dayOf(f.name)) { if (dayOf(f.name) >= first) days.set(f.id, f.name); } else if (monthOf(f.name) >= first.slice(0, 7)) months.push(f);
  }
  if (months.length) for (const f of (await childrenOf(drive, months.map((m) => m.id))).filter(isFolder)) if (dayOf(f.name) >= first) days.set(f.id, f.name);
  const places = new Map();
  if (days.size) for (const f of (await childrenOf(drive, [...days.keys()])).filter(isFolder)) {
    const kind = /print/i.test(f.name) ? "print" : /final/i.test(f.name) ? "final" : "";
    if (kind) places.set(f.id, { area: "month", kind, folder: `${days.get(f.parent)} › ${f.name}` });
  }
  if (places.size) {
    const inside = await childrenOf(drive, [...places.keys()]);
    add(inside, (f) => places.get(f.parent));
    // A folder for one order inside Final or Printing.
    const own = new Map(inside.filter(isFolder).map((f) => [f.id, f]));
    if (own.size) add(await childrenOf(drive, [...own.keys()]), (f) => places.get(own.get(f.parent).parent));
  }
  return { files, stages: stages.length, days: days.size };
}

/** Folders with these names in the connected account, for the first set-up. */
async function findFolders(drive) {
  const { data } = await drive.files.list({
    q: `mimeType = '${FOLDER}' and trashed = false and (name = '0 Today' or name = '1 Month')`,
    fields: "files(id,name,parents)", pageSize: 50, supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  // The pair that lies side by side; "MIS New" has a 1 Month of its own.
  for (const daily of (data.files || []).filter((f) => f.name === "0 Today")) {
    const archive = data.files.find((f) => f.name === "1 Month" && f.parents?.[0] && f.parents[0] === daily.parents?.[0]);
    if (archive) return { daily: daily.id, archive: archive.id };
  }
  return null;
}

module.exports = { readFolders, findFolders, childrenOf, dayOf, monthOf, FOLDER };
