const express = require('express');
const mongoose = require('mongoose');

const Survey = require('../models/survey');
const Question = require('../models/question');
const SurveyOption = require('../models/survey-option');
const Response = require('../models/response');
const requireAuth = require('../middleware/require-auth');
const closeExpiredSurveys = require('../services/survey-status');

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function asyncRoute(handler) {
  return function wrappedRoute(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function idOf(value) {
  return String(value && (value._id || value.id || value));
}

function validateId(value, label) {
  if (!mongoose.isValidObjectId(value)) {
    throw new ApiError(400, 'Invalid ' + label + ' ID.');
  }
}

function validateDate(value, label, now, requireFuture = true) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) {
    throw new ApiError(400, label + ' must be a valid date and time.');
  }
  if (requireFuture && date.getTime() <= now.getTime()) {
    throw new ApiError(400, label + ' must be in the future.');
  }
  return date;
}

function validateOptionTexts(value, required = true) {
  if (!Array.isArray(value)) {
    if (!required && value === undefined) return [];
    throw new ApiError(400, 'Options must be provided as an array.');
  }
  const options = value.map((option) => typeof option === 'string' ? option.trim() : '');
  if (options.some((option) => !option)) {
    throw new ApiError(400, 'Each option must have text.');
  }
  if (options.length < 2 || options.length > 5) {
    throw new ApiError(400, 'Single-choice questions require between 2 and 5 options.');
  }
  return options;
}

function userIdOf(req) {
  return idOf(req.user && (req.user._id || req.user.id || req.user));
}

function createSurveysRouter(options = {}) {
  const models = {
    Survey: options.Survey || Survey,
    Question: options.Question || Question,
    SurveyOption: options.SurveyOption || SurveyOption,
    Response: options.Response || Response
  };
  const clock = options.clock || (() => new Date());
  const router = express.Router();

  if (options.authMiddleware) router.use(options.authMiddleware);
  router.use(requireAuth);
  router.use(asyncRoute(async (req, res, next) => {
    await closeExpiredSurveys(models.Survey, clock());
    next();
  }));

  async function findSurvey(surveyId) {
    validateId(surveyId, 'survey');
    const survey = await models.Survey.findById(surveyId);
    if (!survey) throw new ApiError(404, 'Survey not found.');
    return survey;
  }

  async function requireOwner(survey, req) {
    if (idOf(survey.owner) !== userIdOf(req)) {
      throw new ApiError(403, 'Only the survey owner can perform this action.');
    }
    if (survey.seedKey) {
      throw new ApiError(409, 'Seeded surveys are read-only.');
    }
  }

  async function surveyForQuestion(questionId, req) {
    validateId(questionId, 'question');
    const question = await models.Question.findById(questionId);
    if (!question) throw new ApiError(404, 'Question not found.');
    const survey = await findSurvey(idOf(question.survey));
    await requireOwner(survey, req);
    const responseCount = await models.Response.countDocuments({ survey: survey._id });
    if (responseCount > 0) {
      throw new ApiError(409, 'Questions cannot be changed after a response has been submitted.');
    }
    return { question, survey };
  }

  async function optionForOwner(optionId, req) {
    validateId(optionId, 'option');
    const option = await models.SurveyOption.findById(optionId);
    if (!option) throw new ApiError(404, 'Option not found.');
    const { question, survey } = await surveyForQuestion(idOf(option.question), req);
    return { option, question, survey };
  }

  async function serializeSurvey(survey, includeQuestions = false) {
    const result = {
      id: idOf(survey._id),
      title: survey.title,
      description: survey.description,
      owner: idOf(survey.owner),
      status: survey.status,
      closesAt: survey.closesAt,
      questionEditingAllowed: !survey.seedKey &&
        await models.Response.countDocuments({ survey: survey._id }) === 0
    };
    if (includeQuestions) {
      const questions = await models.Question.find({ survey: survey._id });
      questions.sort((left, right) => left.position - right.position);
      const questionIds = questions.map((question) => question._id);
      const optionsList = questionIds.length
        ? await models.SurveyOption.find({ question: { $in: questionIds } })
        : [];
      optionsList.sort((left, right) => left.position - right.position);
      const optionsByQuestion = new Map();
      for (const option of optionsList) {
        const key = idOf(option.question);
        if (!optionsByQuestion.has(key)) optionsByQuestion.set(key, []);
        optionsByQuestion.get(key).push({
          id: idOf(option._id),
          text: option.text,
          position: option.position
        });
      }
      result.questions = questions.map((question) => ({
        id: idOf(question._id),
        prompt: question.prompt,
        type: question.type,
        position: question.position,
        options: optionsByQuestion.get(idOf(question._id)) || []
      }));
    } else {
      result.questionCount = await models.Question.countDocuments({ survey: survey._id });
    }
    return result;
  }

  async function validateSurveyQuestions(survey) {
    const questions = await models.Question.find({ survey: survey._id });
    if (!questions.length) {
      throw new ApiError(400, 'Add at least one question before publishing.');
    }
    for (const question of questions) {
      if (!question.prompt || !question.prompt.trim()) {
        throw new ApiError(400, 'Every question must have text.');
      }
      const questionOptions = await models.SurveyOption.find({ question: question._id });
      if (question.type === 'single_choice') {
        if (questionOptions.length < 2 || questionOptions.length > 5) {
          throw new ApiError(400, 'Each single-choice question must have between 2 and 5 options.');
        }
        if (questionOptions.some((option) => !option.text || !option.text.trim())) {
          throw new ApiError(400, 'Every single-choice option must have text.');
        }
      } else if (question.type === 'text' && questionOptions.length) {
        throw new ApiError(400, 'Text questions cannot have options.');
      } else if (!['single_choice', 'text'].includes(question.type)) {
        throw new ApiError(400, 'Question type is invalid.');
      }
    }
  }

  router.get('/surveys', asyncRoute(async (req, res) => {
    const surveys = await models.Survey.find({ owner: userIdOf(req) });
    surveys.sort((left, right) => new Date(right.updatedAt || right.createdAt) - new Date(left.updatedAt || left.createdAt));
    const result = [];
    for (const survey of surveys) result.push(await serializeSurvey(survey));
    res.json({ surveys: result });
  }));

  router.post('/surveys', asyncRoute(async (req, res) => {
    const { title, description } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) {
      throw new ApiError(400, 'Survey title is required.');
    }
    const closesAt = validateDate(req.body.closesAt, 'Closing date', clock());
    const survey = await models.Survey.create({
      title: title.trim(),
      description: typeof description === 'string' && description.trim()
        ? description.trim()
        : title.trim(),
      owner: userIdOf(req),
      closesAt,
      status: 'draft'
    });
    res.status(201).json({ survey: await serializeSurvey(survey, true) });
  }));

  router.get('/surveys/:surveyId', asyncRoute(async (req, res) => {
    const survey = await findSurvey(req.params.surveyId);
    const isOwner = idOf(survey.owner) === userIdOf(req);
    if (!isOwner && !['published', 'closed'].includes(survey.status)) {
      throw new ApiError(404, 'Survey not found.');
    }
    res.json({
      survey: await serializeSurvey(survey, true),
      isOwner
    });
  }));

  router.put('/surveys/:surveyId', asyncRoute(async (req, res) => {
    const survey = await findSurvey(req.params.surveyId);
    await requireOwner(survey, req);
    const { title, description, closesAt } = req.body || {};
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        throw new ApiError(400, 'Survey title is required.');
      }
      survey.title = title.trim();
    }
    if (description !== undefined) {
      if (typeof description !== 'string' || !description.trim()) {
        throw new ApiError(400, 'Survey description cannot be empty.');
      }
      survey.description = description.trim();
    }
    if (closesAt !== undefined) {
      survey.closesAt = validateDate(closesAt, 'Closing date', clock());
    }
    await survey.save();
    res.json({ survey: await serializeSurvey(survey, true) });
  }));

  router.delete('/surveys/:surveyId', asyncRoute(async (req, res) => {
    const survey = await findSurvey(req.params.surveyId);
    await requireOwner(survey, req);
    const responseCount = await models.Response.countDocuments({ survey: survey._id });
    if (responseCount) {
      throw new ApiError(409, 'Surveys with submitted responses cannot be deleted.');
    }
    const questions = await models.Question.find({ survey: survey._id });
    const questionIds = questions.map((question) => question._id);
    if (questionIds.length) {
      await models.SurveyOption.deleteMany({ question: { $in: questionIds } });
      await models.Question.deleteMany({ survey: survey._id });
    }
    await models.Survey.deleteOne({ _id: survey._id });
    res.json({ message: 'Survey deleted.' });
  }));

  router.post('/surveys/:surveyId/questions', asyncRoute(async (req, res) => {
    const survey = await findSurvey(req.params.surveyId);
    await requireOwner(survey, req);
    const body = req.body || {};
    const { prompt, type } = body;
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new ApiError(400, 'Question text is required.');
    }
    if (!['single_choice', 'text'].includes(type)) {
      throw new ApiError(400, 'Question type must be single_choice or text.');
    }
    const optionTexts = type === 'single_choice'
      ? validateOptionTexts(body.options)
      : [];
    if (type === 'text' && Array.isArray(body.options) && body.options.length) {
      throw new ApiError(400, 'Text questions cannot have options.');
    }

    const responseCount = await models.Response.countDocuments({ survey: survey._id });
    if (responseCount) {
      throw new ApiError(409, 'Questions cannot be changed after a response has been submitted.');
    }
    const existingQuestions = await models.Question.find({ survey: survey._id });
    const position = existingQuestions.reduce(
      (maximum, question) => Math.max(maximum, question.position),
      0
    ) + 1;
    const question = await models.Question.create({
      survey: survey._id,
      prompt: prompt.trim(),
      type,
      position
    });

    try {
      if (optionTexts.length) {
        await models.SurveyOption.insertMany(optionTexts.map((text, index) => ({
          question: question._id,
          text,
          position: index + 1
        })));
      }
    } catch (error) {
      await models.SurveyOption.deleteMany({ question: question._id });
      await models.Question.deleteOne({ _id: question._id });
      throw error;
    }
    res.status(201).json({ question: await serializeSurvey(survey, true).then((item) => item.questions.find((entry) => entry.id === idOf(question._id))) });
  }));

  router.put('/questions/:questionId', asyncRoute(async (req, res) => {
    const { question, survey } = await surveyForQuestion(req.params.questionId, req);
    const body = req.body || {};
    const { prompt, type } = body;
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new ApiError(400, 'Question text is required.');
    }
    const nextType = type === undefined ? question.type : type;
    if (!['single_choice', 'text'].includes(nextType)) {
      throw new ApiError(400, 'Question type must be single_choice or text.');
    }
    const existingOptions = await models.SurveyOption.find({ question: question._id });
    const replacingChoiceOptions = nextType === 'single_choice' &&
      (question.type !== 'single_choice' || body.options !== undefined);
    const optionTexts = replacingChoiceOptions
      ? validateOptionTexts(body.options)
      : [];
    if (nextType === 'text' && Array.isArray(body.options) && body.options.length) {
      throw new ApiError(400, 'Text questions cannot have options.');
    }

    question.prompt = prompt.trim();
    question.type = nextType;
    await question.save();
    if (nextType === 'text' && existingOptions.length) {
      await models.SurveyOption.deleteMany({ question: question._id });
    } else if (replacingChoiceOptions) {
      await models.SurveyOption.deleteMany({ question: question._id });
      await models.SurveyOption.insertMany(optionTexts.map((text, index) => ({
        question: question._id,
        text,
        position: index + 1
      })));
    }
    const result = await serializeSurvey(survey, true);
    res.json({ question: result.questions.find((entry) => entry.id === idOf(question._id)) });
  }));

  router.delete('/questions/:questionId', asyncRoute(async (req, res) => {
    const { question } = await surveyForQuestion(req.params.questionId, req);
    await models.SurveyOption.deleteMany({ question: question._id });
    await models.Question.deleteOne({ _id: question._id });
    res.json({ message: 'Question deleted.' });
  }));

  router.put('/surveys/:surveyId/questions/reorder', asyncRoute(async (req, res) => {
    const survey = await findSurvey(req.params.surveyId);
    await requireOwner(survey, req);
    const responseCount = await models.Response.countDocuments({ survey: survey._id });
    if (responseCount) {
      throw new ApiError(409, 'Questions cannot be changed after a response has been submitted.');
    }
    const { questionIds } = req.body || {};
    if (!Array.isArray(questionIds)) {
      throw new ApiError(400, 'questionIds must be an array.');
    }
    questionIds.forEach((questionId) => validateId(questionId, 'question'));
    if (new Set(questionIds.map(String)).size !== questionIds.length) {
      throw new ApiError(400, 'Question IDs must not be duplicated.');
    }
    const questions = await models.Question.find({ survey: survey._id });
    if (
      questions.length !== questionIds.length ||
      questions.some((question) => !questionIds.map(String).includes(idOf(question._id)))
    ) {
      throw new ApiError(400, 'questionIds must include every question in this survey exactly once.');
    }
    const highestPosition = questions.reduce((maximum, question) => Math.max(maximum, question.position), 0);
    const offset = highestPosition + questions.length + 1;
    await models.Question.updateMany({ survey: survey._id }, { $inc: { position: offset } });
    for (let index = 0; index < questionIds.length; index += 1) {
      await models.Question.updateOne(
        { _id: questionIds[index], survey: survey._id },
        { $set: { position: index + 1 } }
      );
    }
    res.json({ survey: await serializeSurvey(survey, true) });
  }));

  router.post('/questions/:questionId/options', asyncRoute(async (req, res) => {
    const { question } = await surveyForQuestion(req.params.questionId, req);
    if (question.type !== 'single_choice') {
      throw new ApiError(400, 'Options can only be added to single-choice questions.');
    }
    const { text } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      throw new ApiError(400, 'Option text is required.');
    }
    const existingOptions = await models.SurveyOption.find({ question: question._id });
    if (existingOptions.length >= 5) {
      throw new ApiError(400, 'Single-choice questions cannot have more than 5 options.');
    }
    const option = await models.SurveyOption.create({
      question: question._id,
      text: text.trim(),
      position: existingOptions.reduce((maximum, item) => Math.max(maximum, item.position), 0) + 1
    });
    res.status(201).json({
      option: { id: idOf(option._id), questionId: idOf(question._id), text: option.text, position: option.position }
    });
  }));

  router.put('/options/:optionId', asyncRoute(async (req, res) => {
    const { option } = await optionForOwner(req.params.optionId, req);
    const { text } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      throw new ApiError(400, 'Option text is required.');
    }
    option.text = text.trim();
    await option.save();
    res.json({
      option: { id: idOf(option._id), questionId: idOf(option.question), text: option.text, position: option.position }
    });
  }));

  router.delete('/options/:optionId', asyncRoute(async (req, res) => {
    const { option, question } = await optionForOwner(req.params.optionId, req);
    const optionsList = await models.SurveyOption.find({ question: question._id });
    if (optionsList.length <= 2) {
      throw new ApiError(400, 'Single-choice questions must keep at least 2 options.');
    }
    await models.SurveyOption.deleteOne({ _id: option._id });
    res.json({ message: 'Option deleted.' });
  }));

  router.post('/surveys/:surveyId/publish', asyncRoute(async (req, res) => {
    const survey = await findSurvey(req.params.surveyId);
    await requireOwner(survey, req);
    if (survey.status !== 'draft') {
      throw new ApiError(409, 'Only draft surveys can be published.');
    }
    validateDate(survey.closesAt, 'Closing date', clock());
    await validateSurveyQuestions(survey);
    survey.status = 'published';
    await survey.save();
    res.json({ survey: await serializeSurvey(survey, true) });
  }));

  router.post('/surveys/:surveyId/close', asyncRoute(async (req, res) => {
    const survey = await findSurvey(req.params.surveyId);
    await requireOwner(survey, req);
    if (survey.status !== 'published') {
      throw new ApiError(409, 'Only published surveys can be closed manually.');
    }
    survey.status = 'closed';
    await survey.save();
    res.json({ survey: await serializeSurvey(survey, true) });
  }));

  router.use((error, req, res, next) => {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error && error.code === 11000) {
      return res.status(409).json({ error: 'A record with the requested ordering already exists.' });
    }
    next(error);
  });

  return router;
}

module.exports = { createSurveysRouter, ApiError, validateOptionTexts };
