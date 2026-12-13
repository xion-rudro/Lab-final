const mongoose = require('mongoose');

const surveyOptionSchema = new mongoose.Schema(
  {
    question: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
    text: { type: String, required: true, trim: true },
    position: { type: Number, required: true, min: 1 },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true }
);

surveyOptionSchema.index({ question: 1, position: 1 }, { unique: true });

module.exports =
  mongoose.models.SurveyOption || mongoose.model('SurveyOption', surveyOptionSchema);
