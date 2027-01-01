// The Archive tab: month folder > day folder > Final / Printing > files.
//
// The new MIS has a 1 Month of its own ("MIS New"), and the office's 1 Month,
// whose link is saved in Google Drive sync. Both are shown as one archive.
const Orders = require('../../repositories/order');
const Customers = require('../../repositories/customer');
const { childrenOf } = require('../driveSync/folders');
const { isWaitingPrintFolder, parseFolderDate, monthFolderSortKey } = require('../driveArchiveFolderService');
const { stageLabel, stageColor } = require('./stages');
const { extractOrderNumber, isBackupFile, applyLinks, applyAssignments, DRIVE_FOLDER_MIME, archiveSectionStage } = require('./fileHelpers');
const { joinOrders, officeFolders } = require('./board');

const PARTS = 25;
const AT_ONCE = 6;
const isFolder = (f) => f.mimeType === DRIVE_FOLDER_MIME;
/** "2025-2026": a folder the office puts the months of a closed year in. */
const isYearFolder = (name) => /^\s*\d{4}\s*[-–]\s*\d{2,4}\s*$/.test(String(name));

/** The archives to read: [{ id, office }]. */
async function archiveFolders() {
  const own = process.env.DRIVE_ARCHIVE_FOLDER_ID || '';
  const office = (await officeFolders()).archive;
  return [...(office ? [{ id: office, office: true }] : []), ...(own && own !== office ? [{ id: own, office: false }] : [])];
}

/** What lies in many folders, as a map from folder to its children. */
async function childrenByParent(drive, ids) {
  const parts = [];
  for (let i = 0; i < ids.length; i += PARTS) parts.push(ids.slice(i, i + PARTS));
  const byParent = new Map(ids.map((id) => [id, []]));
  for (let i = 0; i < parts.length; i += AT_ONCE) {
    const found = await Promise.all(parts.slice(i, i + AT_ONCE).map((part) => childrenOf(drive, part)));
    found.flat().forEach((f) => byParent.get(f.parent)?.push(f));
  }
  return byParent;
}

/** One archive: { months: [name], days: [{ dateName, monthName, dateFolderId, sections }] }. */
async function readArchive(drive, { id, office }) {
  const top = (await childrenByParent(drive, [id])).get(id).filter(isFolder);
  const years = top.filter((f) => isYearFolder(f.name));
  const inYears = years.length ? [...(await childrenByParent(drive, years.map((f) => f.id))).values()].flat().filter(isFolder) : [];
  const months = [...top.filter((f) => !isYearFolder(f.name)), ...inYears];

  const daysOf = await childrenByParent(drive, months.map((m) => m.id));
  const days = months.flatMap((month) => daysOf.get(month.id).filter(isFolder).map((day) => ({ day, month })));
  const insideDay = await childrenByParent(drive, days.map(({ day }) => day.id));
  // The tab does not show Printing, and the office's has thousands of files.
  const sectionsOf = (day) => insideDay.get(day.id).filter((f) => isFolder(f) && !(office && archiveSectionStage(f.name) === 6));
  const insideSection = await childrenByParent(drive, days.flatMap(({ day }) => sectionsOf(day).map((s) => s.id)));

  const fileOf = (file, { day, month }, section) => {
    const stage = section ? archiveSectionStage(section.name) : null;
    return {
      fileId: file.id,
      fileName: file.name,
      modifiedTime: file.modifiedTime,
      createdTime: file.createdTime,
      size: file.size || null,
      dateFolderName: day.name,
      monthFolderName: month.name,
      sectionFolderName: section?.name || null,
      ...(section ? { isFolder: isFolder(file) } : {}),
      stageNumber: stage,
      stageLabel: stage ? stageLabel(stage) : section?.name || null,
      stageColor: stage ? stageColor(stage) : null,
      // Those numbers were given by the old MIS, so here they prove nothing.
      extractedOrderNumber: office ? null : extractOrderNumber(file.name),
      ...(office ? { officeFile: true } : {}),
    };
  };
  const shown = (f) => isFolder(f) || !isBackupFile(f.name);

  return {
    months: months.map((m) => m.name),
    days: days.map((place) => {
      const sections = sectionsOf(place.day).map((section) => {
        const stage = archiveSectionStage(section.name);
        return {
          sectionName: section.name,
          stageNumber: stage,
          stageLabel: stage ? stageLabel(stage) : section.name,
          stageColor: stage ? stageColor(stage) : null,
          files: insideSection.get(section.id).filter((f) => shown(f) && !isWaitingPrintFolder(f)).map((f) => fileOf(f, place, section)),
        };
      });
      const loose = insideDay.get(place.day.id).filter((f) => !isFolder(f) && shown(f)).map((f) => fileOf(f, place, null));
      if (loose.length) sections.push({ sectionName: 'Other', stageNumber: null, stageLabel: null, stageColor: null, files: loose });
      return { dateName: place.day.name, monthName: place.month.name, dateFolderId: place.day.id, sections: sections.filter((s) => s.files.length) };
    }).filter((d) => d.sections.length),
  };
}

const monthKey = (name) => { const key = monthFolderSortKey(name); return key[0] ? key.join('-') : name; };
const dayKey = (name) => parseFolderDate(name)?.getTime() ?? name;

/** The same month or day in both archives is shown once. */
function mergeArchives(archives) {
  const months = new Map(), days = new Map();
  for (const archive of archives) {
    for (const name of archive.months) if (!months.has(monthKey(name))) months.set(monthKey(name), name);
    for (const day of archive.days) {
      const key = `${monthKey(day.monthName)}|${dayKey(day.dateName)}`;
      const same = days.get(key);
      if (same) same.sections.push(...day.sections);
      else days.set(key, { ...day, monthName: months.get(monthKey(day.monthName)) });
    }
  }
  return {
    months: [...months.values()].sort((a, b) => {
      const [ya, ma] = monthFolderSortKey(a), [yb, mb] = monthFolderSortKey(b);
      return ya - yb || ma - mb;
    }),
    // Newest first; folders without a date come last.
    days: [...days.values()].sort((a, b) => (parseFolderDate(b.dateName)?.getTime() ?? 0) - (parseFolderDate(a.dateName)?.getTime() ?? 0)),
  };
}

/** Files of MIS's own archive belong to the order whose number starts their name. */
async function joinByNumber(files) {
  const numbers = [...new Set(files.map((f) => f.extractedOrderNumber).filter(Boolean))];
  const orders = numbers.length
    ? await Orders.find({ Order_Number: { $in: numbers } }, { Order_uuid: 1, Order_Number: 1, stage: 1, Amount: 1, isTemporary: 1, Customer_uuid: 1 }).lean()
    : [];
  const customers = orders.length
    ? await Customers.find({ Customer_uuid: { $in: orders.map((o) => o.Customer_uuid).filter(Boolean) } }, { Customer_uuid: 1, Customer_name: 1 }).lean()
    : [];
  const orderOf = new Map(orders.map((o) => [o.Order_Number, o]));
  const nameOf = new Map(customers.map((c) => [c.Customer_uuid, c.Customer_name]));
  return applyAssignments(await applyLinks(files.map((file) => {
    const order = orderOf.get(file.extractedOrderNumber);
    return {
      ...file,
      matched: Boolean(order),
      orderUuid: order?.Order_uuid || null,
      orderNumber: order?.Order_Number || file.extractedOrderNumber || null,
      orderStage: order?.stage || null,
      orderAmount: order?.Amount || null,
      isTemporaryOrder: order?.isTemporary || false,
      customerName: nameOf.get(order?.Customer_uuid) || null,
    };
  })));
}

/** Everything the Archive tab shows. */
async function scanArchives(drive, folders) {
  const { months, days } = mergeArchives(await Promise.all(folders.map((f) => readArchive(drive, f))));
  const files = days.flatMap((d) => d.sections.flatMap((s) => s.files));
  const joined = (await Promise.all([joinOrders(files.filter((f) => f.officeFile)), joinByNumber(files.filter((f) => !f.officeFile))])).flat();
  const byId = new Map(joined.map((f) => [f.fileId, f]));
  const matched = joined.filter((f) => f.matched).length;
  return {
    months,
    dates: days.map((d) => ({
      ...d,
      sections: d.sections.map((s) => ({ ...s, files: s.files.map((f) => byId.get(f.fileId) || f) })),
      fileCount: d.sections.reduce((n, s) => n + s.files.length, 0),
    })),
    // The office's older files have no order in this MIS and need none.
    summary: { total: files.length, matched, unmatched: joined.filter((f) => !f.matched && !f.officeFile).length },
  };
}

module.exports = { archiveFolders, scanArchives };
