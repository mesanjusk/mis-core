jest.mock('../../src/repositories/users');
jest.mock('../../src/services/whatsappTemplateService', () => ({ renderTemplate: async (key) => ({ body: key }) }));

const Users = require('../../src/repositories/users');
const { answerOldAttendanceCommand } = require('../../src/services/whatsappAttendanceService');

const send = async (payload, employee) => {
  Users.findOne.mockReturnValue({ lean: async () => employee });
  const sendText = jest.fn();
  const result = await answerOldAttendanceCommand({ payload: { from: '919000000001', ...payload }, sendText });
  return { handled: result.handled, sent: sendText.mock.calls.map(([message]) => message.body) };
};

test.each([{ message: ' Hi ' }, { message: 'start' }, { replyId: 'attn:mark:start', message: 'Start' }])(
  'staff who send %j are told to scan the QR', async (payload) => {
    expect(await send(payload, { User_name: 'Ramesh' })).toEqual({ handled: true, sent: ['attendance.qr_only'] });
  }
);

test('someone who is not staff gets no answer', async () => {
  expect(await send({ message: 'hi' }, null)).toEqual({ handled: true, sent: [] });
});

test('other messages are left to the rest of the MIS', async () => {
  expect(await send({ message: 'Order 12 ready?' }, { User_name: 'Ramesh' })).toEqual({ handled: false, sent: [] });
});
