const mongoose = require('mongoose');

const endpointSchema = new mongoose.Schema({
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
  },
  url: {
    type: String,
    required: true,
    trim: true,
  },
  // Only GET and HEAD are supported initially.
  method: {
    type: String,
    enum: ['GET', 'HEAD'],
    default: 'GET',
  },
  intervalMinutes: {
    type: Number,
    default: 5,
    min: 1,
  },
  timeoutMs: {
    type: Number,
    default: 5000,
    min: 100,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  currentStatus: {
    type: String,
    enum: ['up', 'down', 'unknown'],
    default: 'unknown',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

endpointSchema.index({ owner: 1, isActive: 1 });

module.exports = mongoose.model('Endpoint', endpointSchema);
