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
    maxlength: 100,
  },
  url: {
    type: String,
    required: true,
    trim: true,
    // Rendered/validated form can expand (punycode, percent-encoding), so the
    // cap applies to the normalized URL stored by the controller.
    maxlength: 2048,
  },
  // Only GET and HEAD are supported initially.
  method: {
    type: String,
    enum: ['GET', 'HEAD'],
    default: 'GET',
  },
  // Phase 3 decision: check intervals are restricted to a fixed list so the
  // Phase 4 scheduler stays simple and abuse-limited.
  intervalMinutes: {
    type: Number,
    enum: [1, 5, 10, 15],
    default: 5,
  },
  // Phase 3 decision: request timeouts are restricted to a fixed list.
  timeoutMs: {
    type: Number,
    enum: [5000, 10000, 15000, 30000],
    default: 10000,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  // Server-managed only (set by the Phase 4 checker); never client-writable.
  currentStatus: {
    type: String,
    enum: ['up', 'down', 'unknown'],
    default: 'unknown',
  },
  // Next due time is server-managed; null means the monitor is due now.
  nextCheckAt: { type: Date, default: null },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Keep updatedAt honest on every save() (controllers update via document
// save, so validators and this hook always run).
endpointSchema.pre('save', function () {
  this.updatedAt = new Date();
});

endpointSchema.index({ owner: 1, isActive: 1 });
endpointSchema.index({ isActive: 1, nextCheckAt: 1 });
// Newest-first per-owner listing for GET /api/endpoints.
endpointSchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model('Endpoint', endpointSchema);
