const { v4: uuid } = require('uuid');
const Orders = require('../repositories/order');
const Users = require('../repositories/users');
const Usertasks = require('../repositories/usertask');
const usertaskNumber = require('./usertaskNumberService');
const VendorMaster = require('../repositories/vendorMaster');
const logger = require('../utils/logger');
const { groupsWorkingAs } = require('../utils/listMeanings');
const { ORDER_STAGES } = require('../constants/orderStages');
const { resolveOrderFilter } = require('../utils/orderFilter');
const { updateOrderStage } = require('./orderLifecycleService');

async function autoAssignStep(step, order) {
  if (!step.autoAssignGroup) return null;
  try {
    const users = await Users.find({
      Office_pc: { $ne: true }, // a PC does no work itself
      $or: [
        { User_group: groupsWorkingAs(new RegExp(step.autoAssignGroup, 'i')) },
        { Role: new RegExp(step.autoAssignGroup, 'i') },
      ],
    }).sort({ createdAt: 1 }).lean();

    if (!users.length) return null;
    const assignee = users[0];

    const orderNumber = order.Order_Number || '';
    const customerName = order.Customer_name || order.customerName || '';
    const taskName = `${step.label} for Order #${orderNumber} — ${customerName}`.trim();

    const duplicate = await Usertasks.findOne({ Usertask_name: taskName, Status: { $in: ['Pending', 'pending'] } }).lean();
    if (duplicate) return assignee.User_name;

    const now = new Date();
    await Usertasks.create({
      Usertask_uuid: uuid(),
      Usertask_Number: await usertaskNumber.allocate(),
      User: assignee.User_name,
      Usertask_name: taskName,
      Date: now,
      Time: now.toLocaleTimeString('en-US', { hour12: false }),
      Deadline: order.dueDate || new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      Remark: `Auto-assigned from order workflow. Order UUID: ${order.Order_uuid || order._id}`,
      Status: 'Pending',
    });
    return assignee.User_name;
  } catch (err) {
    logger.error('workflowStepService autoAssignStep failed:', err.message);
    return null;
  }
}

async function resolvePreferredVendor(preferredVendorUuid) {
  if (!preferredVendorUuid) return null;
  return VendorMaster.findOne({ Vendor_uuid: preferredVendorUuid }).lean();
}

async function completeWorkflowStep(orderIdOrUuid, stepId) {
  const filter = resolveOrderFilter(orderIdOrUuid);
  if (!filter) throw Object.assign(new Error('Order id required'), { statusCode: 400 });

  const order = await Orders.findOne(filter);
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  const steps = order.workflowSteps || [];
  const stepIdx = steps.findIndex((s) => s.stepId === stepId);
  if (stepIdx === -1) throw Object.assign(new Error('Workflow step not found'), { statusCode: 404 });

  const step = steps[stepIdx];
  if (step.status === 'done') return Orders.findById(order._id).lean();

  step.status = 'done';
  step.completedAt = new Date();

  // Find and activate the next pending step
  const nextStep = steps.slice(stepIdx + 1).find((s) => s.status === 'pending');
  if (nextStep) {
    nextStep.status = 'active';
    nextStep.startedAt = new Date();
  }

  await order.save();

  // Auto-advance stage, routed through orderLifecycleService (the one writer
  // of order.stage) so the no-rollback rule and stage side effects apply
  // uniformly.
  if (nextStep && nextStep.stage) {
    const currentIdx = ORDER_STAGES.indexOf(String(order.stage || 'enquiry').toLowerCase());
    const stepStageIdx = ORDER_STAGES.indexOf(nextStep.stage);
    if (stepStageIdx > currentIdx) {
      try {
        await updateOrderStage({ orderId: order._id, stage: nextStep.stage });
      } catch (stageErr) {
        logger.error('workflowStepService: failed to auto-advance stage:', stageErr.message);
      }
    }
  }

  // Auto-assign next step after save
  if (nextStep) {
    const assignedTo = await autoAssignStep(nextStep, order);
    if (assignedTo) {
      await Orders.updateOne(
        { _id: order._id, 'workflowSteps.stepId': nextStep.stepId },
        { $set: { 'workflowSteps.$.assignedTo': assignedTo } }
      );
    }

    if (nextStep.requiresVendor && nextStep.preferredVendorUuid) {
      const vendor = await resolvePreferredVendor(nextStep.preferredVendorUuid);
      if (vendor) {
        await Orders.updateOne(
          { _id: order._id, 'workflowSteps.stepId': nextStep.stepId },
          { $set: { 'workflowSteps.$.vendorId': vendor.Vendor_uuid, 'workflowSteps.$.vendorName': vendor.Vendor_name } }
        );
      }
    }
  }

  return Orders.findById(order._id).lean();
}

module.exports = { completeWorkflowStep };
