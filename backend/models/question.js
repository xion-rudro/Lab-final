const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema(
  {
    survey: { type: mongoose.Schema.Types.ObjectId, ref: 'Survey', required: true },
    prompt: { type: String, required: true, trim: true },
    type: { type: String, enum: ['single_choice', 'text'], required: true },
    position: { type: Number, required: true, min: 1 },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true }
);

questionSchema.index({ survey: 1, position: 1 }, { unique: true });

module.exports = mongoose.models.Question || mongoose.model('Question', questionSchema);
