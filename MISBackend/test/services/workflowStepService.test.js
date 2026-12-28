require('../helpers/mongoSetup');
const { v4: uuid } = require('uuid');
const Orders = require('../../src/repositories/order');
const { completeWorkflowStep } = require('../../src/services/workflowStepService');

const createOrder = (overrides = {}) =>
  Orders.create({
    Order_uuid: uuid(),
    Order_Number: Math.floor(Math.random() * 1_000_000),
    Customer_uuid: 'cust-1',
    Items: [{ Item: 'Business Cards', Quantity: 100, Rate: 2, Amount: 200 }],
    stage: 'new_design',
    workflowSteps: [
      { stepId: 's1', order: 1, label: 'Design', stage: 'new_design', status: 'active' },
      { stepId: 's2', order: 2, label: 'Print', stage: 'print', status: 'pending' },
    ],
    ...overrides,
  });

describe('workflow steps on existing orders', () => {
  test('completing a step advances the order to the next step stage', async () => {
    const order = await createOrder();
    await completeWorkflowStep(order._id, 's1');

    const updated = await Orders.findById(order._id);
    expect(updated.stage).toBe('print');
    expect(updated.workflowSteps[0].status).toBe('done');
    expect(updated.workflowSteps[1].status).toBe('active');
  });

  test('an order already further ahead is not rolled back', async () => {
    const order = await createOrder({ stage: 'ready' });
    await completeWorkflowStep(order._id, 's1');
    expect((await Orders.findById(order._id)).stage).toBe('ready');
  });
});
