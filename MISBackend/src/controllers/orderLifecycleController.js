const { updateOrderStage } = require('../services/orderLifecycleService');

const patchOrderStage = async (req, res) => {
  try {
    const updated = await updateOrderStage({
      orderId: req.params.id,
      stage: req.body?.stage,
      user: req.user?.userName || '',
    });

    return res.status(200).json({
      success: true,
      message: 'Order stage updated successfully',
      result: updated,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to update order stage',
    });
  }
};

module.exports = {
  patchOrderStage,
};
