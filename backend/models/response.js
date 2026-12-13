const mongoose = require('mongoose');

const responseSchema = new mongoose.Schema(
  {
    survey: { type: mongoose.Schema.Types.ObjectId, ref: 'Survey', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    submittedAt: { type: Date, required: true },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true }
);

// Enforces at most one response per user for each survey.
responseSchema.index({ survey: 1, user: 1 }, { unique: true });

module.exports = mongoose.models.Response || mongoose.model('Response', responseSchema);
