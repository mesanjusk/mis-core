const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { completeWorkflowStep } = require('../services/workflowStepService');

router.use(requireAuth);

// Marks one step done on an order that already carries workflow steps.
router.patch('/:orderUuid/steps/:stepId/done', async (req, res) => {
  try {
    const result = await completeWorkflowStep(req.params.orderUuid, req.params.stepId);
    res.json({ success: true, result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
});

module.exports = router;
