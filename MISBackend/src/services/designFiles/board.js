// The files on the Design Board: read from the numbered folders in Google Drive
// and joined to their orders and to the people they are assigned to.
const Orders = require('../../repositories/order');
const Customers = require('../../repositories/customer');
const { getAuthorizedDriveClient } = require('../googleDriveOAuthService');
const { stageLabel, stageColor } = require('./stages');
const { folderStageNumber, extractOrderNumber, listChildren, TEMP_CUSTOMER_UUID, applyLinks, applyAssignments } = require('./fileHelpers');
const logger = require('../../utils/logger');

/** The numbered folders and their files. */
async function listFolderFiles(drive, dailyFolderId) {
  // 1. Get all numbered subfolders
  const allFolders = await listChildren(drive, dailyFolderId, 'application/vnd.google-apps.folder');
  const numbered = allFolders
    .map((f) => ({ ...f, stageNumber: folderStageNumber(f.name) }))
    .filter((f) => f.stageNumber !== null)
    .sort((a, b) => a.stageNumber - b.stageNumber);

  // 2. List files in all subfolders in parallel (backup files already excluded by listChildren)
  const folderScans = await Promise.all(
    numbered.map(async (folder) => {
      // Printing folders MIS made early are not design files: listed here they
      // would look like unmatched files waiting for an order.
      const files = (await listChildren(drive, folder.id)).filter((file) => !file.appProperties?.misPrintFolder);
      return files.map((file) => ({
        fileId: file.id,
        fileName: file.name,
        mimeType: file.mimeType,
        modifiedTime: file.modifiedTime,
        createdTime: file.createdTime,
        size: file.size || null,
        folderName: folder.name,
        stageNumber: folder.stageNumber,
        stageLabel: stageLabel(folder.stageNumber),
        stageColor: stageColor(folder.stageNumber),
        extractedOrderNumber: extractOrderNumber(file.name),
      }));
    })
  );

  const allFiles = folderScans.flat().filter(f => !(f.stageNumber === 1 && /^\d+\.cdr$/i.test(f.fileName)));
  return { numbered, files: allFiles };
}

/** The files with their order, customer and assigned person. */
async function joinOrders(allFiles) {
  // 3. Batch-fetch all matching orders from MIS (by filename-extracted number)
  const orderNumbers = [...new Set(allFiles.map((f) => f.extractedOrderNumber).filter(Boolean))];
  const orders = allFiles.length
    ? await Orders.find(
        { $or: [{ Order_Number: { $in: orderNumbers } }, { autoDesignIntake: true, 'driveFile.fileId': { $in: allFiles.map(f => f.fileId) } }] },
        { Order_uuid: 1, Order_Number: 1, stage: 1, Amount: 1, orderNote: 1, isTemporary: 1, Customer_uuid: 1, autoDesignIntake: 1, autoDesignName: 1, driveFile: 1 }
      ).lean()
    : [];
  const orderByNumber = {};
  orders.forEach((o) => { orderByNumber[o.Order_Number] = o; });
  const intakeByFileId = new Map(orders.filter(o => o.autoDesignIntake && o.driveFile?.fileId).map(o => [o.driveFile.fileId, o]));

  // Customer names for the assign menu / row badges — orders only carry
  // Customer_uuid, so resolve display names once per batch here.
  const customerUuids = [...new Set(orders.map((o) => o.Customer_uuid).filter(Boolean))];
  const customerNameByUuid = {};
  if (customerUuids.length) {
    const customerDocs = await Customers.find(
      { Customer_uuid: { $in: customerUuids } },
      { Customer_uuid: 1, Customer_name: 1 }
    ).lean();
    customerDocs.forEach((c) => { customerNameByUuid[c.Customer_uuid] = c.Customer_name; });
  }

  // 4. Enrich files with matched order data (filename-based matching)
  let enriched = allFiles.map((file) => {
    const numericMatch = file.extractedOrderNumber ? orderByNumber[file.extractedOrderNumber] || null : null;
    const order = intakeByFileId.get(file.fileId) || (numericMatch?.autoDesignIntake ? null : numericMatch);
    return {
      ...file,
      matched: !!order,
      orderUuid: order?.Order_uuid || null,
      orderNumber: order?.Order_Number || file.extractedOrderNumber || null,
      orderStage: order?.stage || null,
      orderAmount: order?.Amount || null,
      isTemporaryOrder: order?.isTemporary || false,
      autoDesignIntake: !!order?.autoDesignIntake && order?.driveFile?.fileId === file.fileId,
      customerName: order ? (order.autoDesignIntake && order.Customer_uuid === TEMP_CUSTOMER_UUID ? order.autoDesignName : customerNameByUuid[order.Customer_uuid]) || null : null,
      linkedViaManual: false,
    };
  });

  // 5. For still-unmatched files, check DesignFileLink (manual links override)
  enriched = await applyLinks(enriched);

  // 5b. Merge in any file assignments (independent of order-matching)
  enriched = await applyAssignments(enriched);
  return enriched;
}

// Folders shown as columns of the board; Final (5) and Printing (6) are not design work.
const BOARD_STAGES = new Set([1, 2, 3, 4, 7]);
const KEEP_MS = 60_000;
const WAIT_MS = 6_000;
let kept = { at: 0, files: [] };
let running = null;

async function readFolders() {
  const drive = await getAuthorizedDriveClient();
  const { files } = await listFolderFiles(drive, process.env.DRIVE_DAILY_FOLDER_ID);
  kept = { at: Date.now(), files: files.filter((f) => BOARD_STAGES.has(f.stageNumber)) };
}

/**
 * The board's files for the day's work. Many phones ask for it, so the folders are
 * read at most once a minute. Attendance must work without Google Drive: when it
 * does not answer, the files read last are used.
 */
async function boardFiles() {
  if (!process.env.DRIVE_DAILY_FOLDER_ID) return [];
  if (Date.now() - kept.at > KEEP_MS) {
    running ||= readFolders().finally(() => { running = null; });
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Google Drive did not answer in time')), WAIT_MS); });
    try { await Promise.race([running, late]); } catch (err) {
      logger.warn({ err: err.message }, 'The Design Board could not be read for the day\'s work');
      kept.at = Date.now() - KEEP_MS / 2; // asked again in half a minute, not by every phone
    } finally { clearTimeout(timer); }
  }
  return kept.files.length ? joinOrders(kept.files) : [];
}
const forgetBoard = () => { kept = { at: 0, files: [] }; };

module.exports = { listFolderFiles, joinOrders, boardFiles, forgetBoard };
