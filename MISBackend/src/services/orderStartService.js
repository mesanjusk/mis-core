// What happens once, when an order is confirmed: a job for every item and
// add-on, jobs for vendors chosen by hand, and the design file on Drive.
const Orders = require("../repositories/order");
const Customers = require("../repositories/customer");
const GoogleDriveToken = require("../repositories/googleDriveToken");
const { copyOrderTemplateFileOAuth, isGoogleAuthError } = require("./googleDriveOAuthService");
const { syncOrderJobs } = require("./orderJobService");
const { syncVendorJobsForOrder, resolveDrivePayloadConfig } = require("../routes/Order/_shared");
const logger = require("../utils/logger");

async function makeDriveFile(order, body) {
  const config = resolveDrivePayloadConfig(body);
  const base = { templateFileId: config.templateFileId || null, folderId: config.targetFolderId || null, error: null };
  if (!config.automationEnabled) return { ...base, status: "skipped" };
  try {
    if (!config.templateFileId) throw new Error("Drive template file is not configured");
    const customer = await Customers.findOne({ Customer_uuid: order.Customer_uuid }).lean();
    if (!customer) throw new Error("Customer not found for drive file copy");
    const description = String(order.orderNote || "").trim() || String(order.Items?.[0]?.Remark || "").trim() || "Work";
    const copied = await copyOrderTemplateFileOAuth({
      templateFileId: config.templateFileId, targetFolderId: config.targetFolderId, orderNumber: order.Order_Number,
      customerName: customer.Customer_name || "Customer", description, mobileNumber: customer.Mobile_number || "",
    });
    return {
      ...base, status: "created", fileId: copied.id || null, name: copied.name || null, description: copied.description || description,
      webViewLink: copied.webViewLink || null, webContentLink: copied.webContentLink || null, createdAt: new Date(),
    };
  } catch (err) {
    logger.error("Google Drive copy error:", err);
    const reconnectRequired = Boolean(err?.reconnectRequired) || isGoogleAuthError(err);
    if (reconnectRequired) await GoogleDriveToken.deleteMany({ provider: "google_drive" });
    return {
      ...base, status: "failed", reconnectRequired, createdAt: null,
      error: reconnectRequired ? "Google Drive disconnected. Please reconnect Google Drive." : err.message || "Unknown drive error",
    };
  }
}

/** order must have its order number. */
async function startOrderWork(order, { body = {}, user = "" } = {}) {
  const vendorJobs = order.vendorAssignments?.length
    ? await syncVendorJobsForOrder(order, order.vendorAssignments, body.createdBy || user || "system")
    : [];
  await syncOrderJobs(order.Order_uuid, { user });
  // An order made from a design file already has its file.
  const driveFile = order.driveFile?.status === "created" ? order.driveFile : await makeDriveFile(order, body);
  await Orders.updateOne({ _id: order._id }, { $set: { driveFile } });
  return { vendorJobs, driveFile, driveWarning: driveFile.status === "failed" ? driveFile.error : null };
}

module.exports = { startOrderWork };
