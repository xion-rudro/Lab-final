const Survey = require('../models/survey');

async function closeExpiredSurveys(SurveyModel = Survey, now = new Date()) {
  return SurveyModel.updateMany(
    { status: 'published', closesAt: { $lte: now } },
    { $set: { status: 'closed' } }
  );
}

module.exports = closeExpiredSurveys;
