const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  // Only the bcrypt hash is stored — never the plain password.
  // select:false keeps the hash out of normal query results; the login flow
  // opts in explicitly with .select('+passwordHash').
  passwordHash: {
    type: String,
    required: true,
    select: false,
  },
  // Bumped on logout: auth middleware rejects tokens minted at an older
  // version, so logout truly revokes every outstanding token for this user.
  tokenVersion: {
    type: Number,
    default: 0,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('User', userSchema);
