const express = require('express');
const { protect } = require('../middleware/auth');
const { loadDashboard } = require('../services/dashboardAnalytics');
const router = express.Router();
router.get('/', protect, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, dashboard: await loadDashboard(req.userDoc._id) });
  } catch (err) { next(err); }
});
module.exports = router;
