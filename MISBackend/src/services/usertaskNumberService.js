/** The single allocator for Usertask_Number; see sequenceAllocator.js. */
const Usertasks = require('../repositories/usertask');
const { createSequenceAllocator } = require('./sequenceAllocator');

module.exports = createSequenceAllocator({
  counterId: 'usertask_number',
  model: Usertasks,
  field: 'Usertask_Number',
});
