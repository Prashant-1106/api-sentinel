// Heartbeat endpoint used to verify the API is alive: GET /api/health
const express = require('express');

const router = express.Router();

router.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'API Sentinel backend is running',
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
