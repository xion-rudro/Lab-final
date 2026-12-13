const mongoose = require('mongoose');

const answerSchema = new mongoose.Schema(
  {
    response: { type: mongoose.Schema.Types.ObjectId, ref: 'Response', required: true },
    question: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
    option: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SurveyOption',
      default: undefined
    },
    text: { type: String, trim: true, default: undefined },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true }
);

// One answer per question on a response.
answerSchema.index({ response: 1, question: 1 }, { unique: true });

module.exports = mongoose.models.Answer || mongoose.model('Answer', answerSchema);
