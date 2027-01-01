"use strict";
// Creates one enquiry or order: lines priced by the server and its number. An
// order also gets its jobs and Drive file (services/orderStartService.js).
// Used by the New Order screen (routes/Order/createRouter.js) and for orders placed on sanjusk.in
// (services/websiteOrderService.js), so both are the same kind of order.
const { buildAddonWorkRows } = require("./addonWorkService");
const { v4: uuid } = require("uuid");
const Orders = require("../repositories/order");
const { autoCreateDesignerTask } = require("./orderLifecycleService");
const { buildDefaultDueDate } = require("./orderTaskService");
const { ORDER_STAGES } = require("../constants/orderStages");
const { norm, toDate, idToFilter, normalizeItems, normalizeSteps } = require("../utils/orderHelpers");
const { checkLinePrices } = require("./linePriceCheck");
const { nextOrderNumber, nextEnquiryNumber, claimOrderNumber } = require("./orderNumberService");
const { startOrderWork } = require("./orderStartService");
const { ENQUIRY_STAGES, enquiryLabel, isEnquiry: isStillEnquiry } = require("../utils/orderNumbers");
const {
  DEFAULT_ORDER_ASSIGNEE,
  resolveAssignableUser,
  resolveOfficeAssignee,
  normalizeVendorAssignments,
  enrichOrderItemsAndBuildWorkRows,
} = require("../routes/Order/_shared");

const fail = (status, message) => ({ status, data: { success: false, message } });

/**
 * @param {object} body   what the New Order screen sends
 * @param {{ admin?: boolean, user?: string, website?: object }} ctx
 *   admin: may keep a rate that differs from the price list.
 *   website: set only by the server, for an order placed on sanjusk.in.
 *   drive: set only by the server, for work that came with its file ({ driveFile, driveWork }).
 *   number: set only by the server, for an uploaded order that has its number already.
 * @returns {Promise<{ status: number, data: object }>}
 */
async function createOrder(body = {}, { admin = false, user = "", website = null, number = 0, drive = null } = {}) {
  const {
    Customer_uuid,
    Status = [{}],
    Steps = [],
    Items = [],
    orderMode,
    orderNote,
    vendorAssignments = [],
    Type,
    isEnquiry,
    stage: requestedStage,
    enquiryId = "",
    priority = "medium",
    dueDate = null,
    assignedTo = null,
    assignToUserUuid = null,
    assignToUserId = null,
    productionStepsEnabled,
  } = body;

  if (!Customer_uuid) {
    return fail(400, "Customer_uuid is required");
  }

  const rawType = typeof Type === "string" ? Type.trim().toLowerCase() : "";
  const isEnquiryOnly =
    (typeof isEnquiry === "boolean" && isEnquiry) ||
    rawType === "enquiry" ||
    rawType === "inquiry" ||
    rawType.includes("enquiry") ||
    rawType.includes("inquiry");

  // An order made from a saved enquiry keeps the enquiry's number and date.
  let enquiry = null;
  if (enquiryId && !isEnquiryOnly) {
    enquiry = await Orders.findOne(idToFilter(enquiryId));
    if (!enquiry) return fail(404, "The enquiry was not found. Choose it again.");
    if (!isStillEnquiry(enquiry)) return fail(409, `Enquiry ${enquiryLabel(enquiry)} is already order ${enquiry.Order_Number}.`);
  }
  const stage = isEnquiryOnly ? "enquiry" : String(requestedStage || "").trim().toLowerCase();
  const startStage = isEnquiryOnly || (ORDER_STAGES.includes(stage) && !ENQUIRY_STAGES.has(stage)) ? stage : "new_design";

  const now = new Date();
  const effectiveDueDate = dueDate ? new Date(dueDate) : (!isEnquiryOnly ? buildDefaultDueDate() : null);
  const requestedAssignee = assignedTo || assignToUserUuid || assignToUserId || (isEnquiryOnly ? "" : DEFAULT_ORDER_ASSIGNEE);
  const assignedUserForOrder = !isEnquiryOnly
    ? await resolveOfficeAssignee(requestedAssignee, { fallbackToDefault: true })
    : await resolveAssignableUser(requestedAssignee);
  const assignedDisplayName = assignedUserForOrder?.User_name || (!isEnquiryOnly ? DEFAULT_ORDER_ASSIGNEE : "None");

  const statusDefaults = {
    Task: isEnquiryOnly ? "Enquiry" : "Design",
    Assigned: assignedDisplayName,
    Status_number: 1,
    Delivery_Date: effectiveDueDate || now,
    CreatedAt: now,
  };

  const updatedStatus = (Status || []).map((s) => ({
    ...statusDefaults,
    ...s,
    Delivery_Date: toDate(s?.Delivery_Date, now),
    CreatedAt: toDate(s?.CreatedAt, now),
  }));

  if (!updatedStatus[0]?.Task || !updatedStatus[0]?.Assigned || !updatedStatus[0]?.Delivery_Date) {
    return fail(400, "Task, Assigned, and Delivery_Date are required in Status[0].");
  }

  const flatSteps = productionStepsEnabled === false ? [] : normalizeSteps(Steps);
  const normalizedVendorAssignments = await normalizeVendorAssignments(vendorAssignments);
  const requestedOrderMode = String(orderMode || "").trim().toLowerCase();
  const finalOrderMode = requestedOrderMode === "items" ? "items" : "note";
  const normalizedOrderNote = norm(
    orderNote || body.Remark || body.remark || body.note || body.comments || body.description
  );
  const lineItems = await checkLinePrices(normalizeItems(Items), { admin, user });
  const { enrichedItems, workRows } = await enrichOrderItemsAndBuildWorkRows(lineItems, effectiveDueDate);
  workRows.push(...await buildAddonWorkRows(enrichedItems, { dueDate: effectiveDueDate }));

  const topRemark = normalizedOrderNote;

  if (finalOrderMode === "note" && lineItems.length === 0 && String(topRemark).trim()) {
    lineItems.push({
      Item: "Order Note",
      Quantity: 0,
      Rate: 0,
      Amount: 0,
      Priority: "Normal",
      Remark: String(topRemark).trim(),
    });
  }

  const createdBy = String(body.createdBy || user || "");
  const fields = {
    Customer_uuid,
    orderMode: finalOrderMode,
    Remark: normalizedOrderNote,
    orderNote: normalizedOrderNote,
    vendorAssignments: normalizedVendorAssignments,
    Steps: flatSteps,
    Items: enrichedItems,
    workRows,
    stage: startStage,
    priority: ["low", "medium", "high"].includes(String(priority || "").toLowerCase())
      ? String(priority).toLowerCase()
      : "medium",
    dueDate: effectiveDueDate || null,
    assignedTo: assignedUserForOrder?._id || null,
    assignedToType: "user",
  };

  let newOrder;
  if (enquiry) {
    if (!await claimOrderNumber(enquiry, { user, dueDate: effectiveDueDate })) return fail(409, "This enquiry was just made into an order. Reload the page.");
    newOrder = await Orders.findById(enquiry._id);
    const done = newOrder.Status?.length || 0;
    newOrder.set(fields);
    newOrder.Status.push(...updatedStatus.map((s, i) => ({ ...s, AssignedBy: s.AssignedBy || user, Status_number: done + i + 1 })));
    newOrder.stageHistory.push({ stage: startStage, timestamp: now, by: user, workBy: newOrder.Status?.[done - 1]?.Assigned || "" });
  } else {
    newOrder = new Orders({
      Order_uuid: uuid(),
      ...(isEnquiryOnly ? { Enquiry_Number: await nextEnquiryNumber(number), enquiryDate: now } : { Order_Number: await nextOrderNumber(number) }),
      ...fields,
      createdBy,
      Status: updatedStatus,
      stageHistory: [{ stage: startStage, timestamp: now }],
      driveFile: drive?.driveFile || { status: isEnquiryOnly ? "skipped" : "pending" },
      ...(drive ? { driveWork: drive.driveWork } : {}),
      ...(website ? { source: "website", website } : {}),
    });
  }
  await newOrder.save();

  let work = { vendorJobs: [], driveFile: newOrder.driveFile, driveWarning: null };
  if (!isEnquiryOnly) {
    if (["new_design", "old_design"].includes(newOrder.stage)) await autoCreateDesignerTask(newOrder);
    work = await startOrderWork(newOrder.toObject(), { body, user });
  }

  const savedOrder = await Orders.findById(newOrder._id).lean();

  return { status: 200, data: {
    success: true,
    message: isEnquiryOnly
      ? `Enquiry ${enquiryLabel(savedOrder)} saved`
      : work.driveFile.status === "created"
      ? "Order added successfully and Drive file created"
      : "Order added successfully",
    orderId: newOrder._id,
    orderNumber: savedOrder.Order_Number ?? null,
    enquiryNumber: enquiryLabel(savedOrder) || null,
    result: savedOrder,
    vendorJobs: work.vendorJobs,
    driveFile: work.driveFile,
    warning: work.driveWarning,
  } };
}

module.exports = { createOrder };
