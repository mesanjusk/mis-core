require('../helpers/mongoSetup');
const Usertasks = require('../../src/repositories/usertask');
const Counter = require('../../src/repositories/counter');
const usertaskNumber = require('../../src/services/usertaskNumberService');

const task = (n) => ({
  Usertask_Number: n, User: 'Asha', Usertask_name: `t${n}`, Date: new Date(), Time: '10:00', Deadline: new Date(), Remark: '-', Status: 'Pending',
});

test('starts above tasks numbered without the counter and never repeats a number', async () => {
  usertaskNumber._resetSeedCache();
  await Usertasks.create(task(41));
  await Counter.create({ _id: 'usertask_number', seq: 7 });
  const numbers = await Promise.all(Array.from({ length: 5 }, () => usertaskNumber.allocate()));
  expect(numbers.sort((a, b) => a - b)).toEqual([42, 43, 44, 45, 46]);
});
