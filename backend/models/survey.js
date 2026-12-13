const mongoose = require('mongoose');

const surveySchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: ['draft', 'published', 'closed'],
      required: true,
      default: 'draft'
    },
    closesAt: { type: Date, required: true },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true }
);

module.exports = mongoose.models.Survey || mongoose.model('Survey', surveySchema);
