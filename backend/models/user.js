const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // bcrypt hash; authentication code can compare with bcryptjs.compare().
    password: { type: String, required: true },
    tokenVersion: { type: Number, default: 0, select: false },
    role: { type: String, enum: ['admin', 'user'], default: 'user', required: true },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true }
);

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
