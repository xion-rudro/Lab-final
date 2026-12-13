const express = require('express');
const mongoose = require('mongoose');

const Survey = require('../models/survey');
const Question = require('../models/question');
const SurveyOption = require('../models/survey-option');
const Response = require('../models/response');
const Answer = require('../models/answer');
const requireAuth = require('../middleware/require-auth');
const closeExpiredSurveys = require('../services/survey-status');

const EDIT_WINDOW_MS = 2 * 60 * 1000;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function idOf(value) {
  return String(value && (value._id || value.id || value));
}

function validateId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, 'Invalid ' + label + ' ID.');
  }
}

function userIdOf(req) {
  return idOf(req.user && (req.user._id || req.user.id || req.user));
}

function asyncRoute(handler) {
  return function wrappedRoute(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

async function findRespondableSurvey(surveyId, userId, SurveyModel, now) {
  await closeExpiredSurveys(SurveyModel, now);
  validateId(surveyId, 'survey');
  const survey = await SurveyModel.findById(surveyId);
  if (!survey) throw new ApiError(404, 'Survey not found.');
  if (idOf(survey.owner) === userId) {
    throw new ApiError(403, 'Survey owners cannot respond to their own surveys.');
  }
  const closesAt = new Date(survey.closesAt).getTime();
  if (
    survey.status !== 'published' ||
    !Number.isFinite(closesAt) ||
    closesAt <= now.getTime()
  ) {
    throw new ApiError(409, 'This survey is not accepting responses.');
  }
  return survey;
}

async function questionsWithOptions(survey, QuestionModel, OptionModel) {
  const questions = await QuestionModel.find({ survey: survey._id });
  questions.sort((left, right) => left.position - right.position);
  const questionIds = questions.map((question) => question._id);
  const options = questionIds.length
    ? await OptionModel.find({ question: { $in: questionIds } })
    : [];
  const optionsByQuestion = new Map();
  for (const option of options) {
    const key = idOf(option.question);
    if (!optionsByQuestion.has(key)) optionsByQuestion.set(key, []);
    optionsByQuestion.get(key).push(option);
  }
  for (const questionOptions of optionsByQuestion.values()) {
    questionOptions.sort((left, right) => left.position - right.position);
  }

  return questions.map((question) => ({
    question,
    options: optionsByQuestion.get(idOf(question._id)) || []
  }));
}

function serializeSurvey(survey, questionsWithOptionsList) {
  return {
    id: idOf(survey._id),
    title: survey.title,
    description: survey.description,
    closesAt: survey.closesAt,
    questions: questionsWithOptionsList.map(({ question, options }) => ({
      id: idOf(question._id),
      prompt: question.prompt,
      type: question.type,
      options: options.map((option) => ({ id: idOf(option._id), text: option.text }))
    }))
  };
}

async function validateAnswers(survey, submittedAnswers, QuestionModel, OptionModel) {
  if (!Array.isArray(submittedAnswers)) {
    throw new ApiError(400, 'Answers must be provided as an array.');
  }

  const questions = await QuestionModel.find({ survey: survey._id });
  const questionsById = new Map(questions.map((question) => [idOf(question._id), question]));
  const answersByQuestion = new Map();

  for (const answer of submittedAnswers) {
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) {
      throw new ApiError(400, 'Each answer must be an object.');
    }
    validateId(answer.questionId, 'question');
    const questionId = String(answer.questionId);
    const question = questionsById.get(questionId);
    if (!question) throw new ApiError(400, 'An answer references a question outside this survey.');
    if (answersByQuestion.has(questionId)) {
      throw new ApiError(400, 'A question can only have one answer.');
    }

    if (question.type === 'single_choice') {
      validateId(answer.optionId, 'option');
      if (answer.text !== undefined) {
        throw new ApiError(400, 'Single-choice answers cannot include text.');
      }
      answersByQuestion.set(questionId, { question, optionId: String(answer.optionId) });
    } else if (question.type === 'text') {
      if (answer.optionId !== undefined && answer.optionId !== null && answer.optionId !== '') {
        throw new ApiError(400, 'Text answers cannot include an option.');
      }
      if (answer.text !== undefined && typeof answer.text !== 'string') {
        throw new ApiError(400, 'Text answers must be strings.');
      }
      answersByQuestion.set(questionId, {
        question,
        text: typeof answer.text === 'string' ? answer.text.trim() : ''
      });
    } else {
      throw new ApiError(400, 'Unsupported question type.');
    }
  }

  const choices = [];
  for (const question of questions) {
    const answer = answersByQuestion.get(idOf(question._id));
    if (question.type === 'single_choice') {
      if (!answer || !answer.optionId) {
        throw new ApiError(400, 'Every single-choice question requires an answer.');
      }
      choices.push({ question, optionId: answer.optionId });
    }
  }

  const options = choices.length
    ? await OptionModel.find({
        _id: { $in: choices.map((answer) => answer.optionId) }
      })
    : [];
  const optionsById = new Map(options.map((option) => [idOf(option._id), option]));
  const answerDocuments = [];

  for (const question of questions) {
    const answer = answersByQuestion.get(idOf(question._id));
    if (question.type === 'single_choice') {
      const option = answer && optionsById.get(answer.optionId);
      if (!option || idOf(option.question) !== idOf(question._id)) {
        throw new ApiError(400, 'The selected option does not belong to its question.');
      }
      answerDocuments.push({ question: question._id, option: option._id });
    } else if (answer && answer.text) {
      answerDocuments.push({ question: question._id, text: answer.text });
    }
  }
  return answerDocuments;
}

async function serializeResponse(response, models, now) {
  const survey = await models.Survey.findById(response.survey);
  const answers = await models.Answer.find({ response: response._id });
  const questions = await models.Question.find({ survey: response.survey });
  questions.sort((left, right) => left.position - right.position);
  const answersByQuestion = new Map(answers.map((answer) => [idOf(answer.question), answer]));
  const optionIds = answers.map((answer) => answer.option).filter(Boolean);
  const options = optionIds.length
    ? await models.SurveyOption.find({ _id: { $in: optionIds } })
    : [];
  const optionsById = new Map(options.map((option) => [idOf(option._id), option]));

  const submittedAt = new Date(response.submittedAt).getTime();
  const canEdit = Boolean(
    survey &&
    survey.status === 'published' &&
    idOf(survey.owner) !== idOf(response.user) &&
    new Date(survey.closesAt).getTime() > now.getTime() &&
    Number.isFinite(submittedAt) &&
    submittedAt <= now.getTime() &&
    now.getTime() - submittedAt <= EDIT_WINDOW_MS
  );
  return {
    id: idOf(response._id),
    surveyId: idOf(response.survey),
    surveyTitle: survey ? survey.title : '',
    submittedAt: response.submittedAt,
    canEdit,
    answers: questions.map((question) => {
      const answer = answersByQuestion.get(idOf(question._id));
      const option = answer && answer.option && optionsById.get(idOf(answer.option));
      return {
        questionId: idOf(question._id),
        prompt: question.prompt,
        type: question.type,
        optionId: answer && answer.option ? idOf(answer.option) : null,
        optionText: option ? option.text : null,
        text: answer && answer.text ? answer.text : ''
      };
    })
  };
}

function createResponsesRouter(options) {
  const models = {
    Survey: (options && options.Survey) || Survey,
    Question: (options && options.Question) || Question,
    SurveyOption: (options && options.SurveyOption) || SurveyOption,
    Response: (options && options.Response) || Response,
    Answer: (options && options.Answer) || Answer
  };
  const clock = (options && options.clock) || (() => new Date());
  const router = express.Router();
  if (options && options.authMiddleware) {
    router.use(options.authMiddleware);
  }
  router.use(requireAuth);

  router.get('/surveys/available', asyncRoute(async (req, res) => {
    const now = clock();
    await closeExpiredSurveys(models.Survey, now);
    const surveys = await models.Survey.find({
      status: 'published',
      closesAt: { $gt: now },
      owner: { $ne: userIdOf(req) }
    });
    const surveyIds = surveys.map((survey) => survey._id);
    const responses = surveyIds.length
      ? await models.Response.find({ survey: { $in: surveyIds }, user: userIdOf(req) })
      : [];
    const responseBySurvey = new Map(responses.map((response) => [idOf(response.survey), response]));
    res.json({
      surveys: surveys.map((survey) => ({
        id: idOf(survey._id),
        title: survey.title,
        description: survey.description,
        closesAt: survey.closesAt,
        responseId: responseBySurvey.has(idOf(survey._id))
          ? idOf(responseBySurvey.get(idOf(survey._id))._id)
          : null
      }))
    });
  }));

  router.get('/surveys/:surveyId/respond', asyncRoute(async (req, res) => {
    const survey = await findRespondableSurvey(
      req.params.surveyId,
      userIdOf(req),
      models.Survey,
      clock()
    );
    const questions = await questionsWithOptions(survey, models.Question, models.SurveyOption);
    res.json({ survey: serializeSurvey(survey, questions) });
  }));

  router.post('/surveys/:surveyId/responses', asyncRoute(async (req, res) => {
    const survey = await findRespondableSurvey(
      req.params.surveyId,
      userIdOf(req),
      models.Survey,
      clock()
    );
    const userId = userIdOf(req);
    const existing = await models.Response.findOne({ survey: survey._id, user: userId });
    if (existing) throw new ApiError(409, 'You have already responded to this survey.');

    const answers = await validateAnswers(
      survey,
      req.body && req.body.answers,
      models.Question,
      models.SurveyOption
    );
    const response = await models.Response.create({
      survey: survey._id,
      user: userId,
      submittedAt: clock()
    });
    try {
      await models.Answer.insertMany(
        answers.map((answer) => ({ ...answer, response: response._id }))
      );
    } catch (error) {
      await models.Answer.deleteMany({ response: response._id });
      await models.Response.deleteOne({ _id: response._id });
      throw error;
    }
    res.status(201).json({
      response: {
        id: idOf(response._id),
        surveyId: idOf(response.survey),
        submittedAt: response.submittedAt
      }
    });
  }));

  router.get('/surveys/:surveyId/my-response', asyncRoute(async (req, res) => {
    validateId(req.params.surveyId, 'survey');
    const response = await models.Response.findOne({
      survey: req.params.surveyId,
      user: userIdOf(req)
    });
    if (!response) throw new ApiError(404, 'Response not found.');
    res.json({ response: await serializeResponse(response, models, clock()) });
  }));

  router.get('/responses/:responseId', asyncRoute(async (req, res) => {
    validateId(req.params.responseId, 'response');
    const response = await models.Response.findById(req.params.responseId);
    if (!response || idOf(response.user) !== userIdOf(req)) {
      throw new ApiError(404, 'Response not found.');
    }
    res.json({ response: await serializeResponse(response, models, clock()) });
  }));

  router.put('/responses/:responseId', asyncRoute(async (req, res) => {
    validateId(req.params.responseId, 'response');
    const response = await models.Response.findById(req.params.responseId);
    if (!response || idOf(response.user) !== userIdOf(req)) {
      throw new ApiError(404, 'Response not found.');
    }
    const now = clock().getTime();
    const submittedAt = new Date(response.submittedAt).getTime();
    if (
      !Number.isFinite(submittedAt) ||
      submittedAt > now ||
      now - submittedAt > EDIT_WINDOW_MS
    ) {
      throw new ApiError(403, 'The two-minute response editing window has expired.');
    }

    const survey = await findRespondableSurvey(
      idOf(response.survey),
      userIdOf(req),
      models.Survey,
      clock()
    );
    const answers = await validateAnswers(
      survey,
      req.body && req.body.answers,
      models.Question,
      models.SurveyOption
    );
    const answerQuestionIds = answers.map((answer) => answer.question);
    const operations = answers.map((answer) => {
      const update = { $set: { ...answer } };
      delete update.$set.question;
      if (answer.option) update.$unset = { text: 1 };
      else update.$unset = { option: 1 };
      return {
        updateOne: {
          filter: { response: response._id, question: answer.question },
          update,
          upsert: true
        }
      };
    });
    if (operations.length) await models.Answer.bulkWrite(operations);
    await models.Answer.deleteMany({
      response: response._id,
      question: { $nin: answerQuestionIds }
    });

    res.json({ response: await serializeResponse(response, models, clock()) });
  }));

  router.use((error, req, res, next) => {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error && error.code === 11000) {
      return res.status(409).json({ error: 'You have already responded to this survey.' });
    }
    next(error);
  });

  return router;
}

module.exports = { createResponsesRouter, ApiError, EDIT_WINDOW_MS };
