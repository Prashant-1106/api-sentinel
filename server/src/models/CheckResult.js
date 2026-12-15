const mongoose = require('mongoose');

const checkResultSchema = new mongoose.Schema({
  endpoint: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Endpoint',
    required: true,
  },
  outcome: {
    type: String,
    enum: ['success', 'failure', 'timeout', 'error'],
    required: true,
  },
  statusCode: {
    type: Number,
  },
  latencyMs: {
    type: Number,
  },
  errorMessage: {
    type: String,
  },
  checkedAt: {
    type: Date,
    default: Date.now,
  },
  source: {
    type: String,
    enum: ['manual', 'scheduled'],
    required: true,
  },
});

// Fast lookup of an endpoint's history, newest first.
checkResultSchema.index({ endpoint: 1, checkedAt: -1 });

module.exports = mongoose.model('CheckResult', checkResultSchema);
