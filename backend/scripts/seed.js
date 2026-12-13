const path = require('path');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const User = require('../models/user');
const Survey = require('../models/survey');
const Question = require('../models/question');
const SurveyOption = require('../models/survey-option');
const Response = require('../models/response');
const Answer = require('../models/answer');
const connectDB = require('../config/db');

const SAMPLE_PASSWORD = 'Test1234';
const BCRYPT_ROUNDS = 10;

const userDefinitions = [
  {
    seedKey: 'sample-user-admin',
    name: 'Admin User',
    email: 'admin@example.com',
    role: 'admin'
  },
  {
    seedKey: 'sample-user-one',
    name: 'User One',
    email: 'user1@example.com',
    role: 'user'
  },
  {
    seedKey: 'sample-user-two',
    name: 'User Two',
    email: 'user2@example.com',
    role: 'user'
  },
  {
    seedKey: 'sample-user-three',
    name: 'User Three',
    email: 'user3@example.com',
    role: 'user'
  }
];

const surveyDefinitions = [
  {
    seedKey: 'sample-survey-campus-life',
    title: 'Campus Life & Learning Pulse',
    description: 'A published survey with sample responses for testing results and text answers.',
    status: 'published',
    closeInDays: 180,
    questions: [
      {
        seedKey: 'sample-question-library-frequency',
        prompt: 'How often do you use the campus library?',
        type: 'single_choice',
        options: ['Daily', 'Weekly', 'Monthly', 'Rarely or never']
      },
      {
        seedKey: 'sample-question-study-spaces',
        prompt: 'How satisfied are you with campus study spaces?',
        type: 'single_choice',
        options: ['Very satisfied', 'Satisfied', 'Neutral', 'Dissatisfied']
      },
      {
        seedKey: 'sample-question-learning-improvement',
        prompt: 'What one improvement would most improve your learning experience?',
        type: 'text'
      }
    ]
  },
  {
    seedKey: 'sample-survey-event-draft',
    title: 'Student Event Planning',
    description: 'A draft survey for testing unpublished survey editing.',
    status: 'draft',
    closeInDays: 90,
    questions: [
      {
        seedKey: 'sample-question-event-format',
        prompt: 'Which event format would you attend?',
        type: 'single_choice',
        options: ['Workshop', 'Panel discussion', 'Social event']
      },
      {
        seedKey: 'sample-question-event-topic',
        prompt: 'What topic should the event cover?',
        type: 'text'
      }
    ]
  },
  {
    seedKey: 'sample-survey-library-tools',
    title: 'Library Services Check-in',
    description: 'A published survey with no responses yet.',
    status: 'published',
    closeInDays: 120,
    questions: [
      {
        seedKey: 'sample-question-library-service',
        prompt: 'Which library service do you use most?',
        type: 'single_choice',
        options: ['Borrowing books', 'Study rooms', 'Online databases', 'Research support']
      },
      {
        seedKey: 'sample-question-library-resource',
        prompt: 'What library resource would you like to see added?',
        type: 'text'
      }
    ]
  },
  {
    seedKey: 'sample-survey-wellbeing-closed',
    title: 'End-of-Term Wellbeing Check',
    description: 'A closed survey retained for testing closed-survey behavior.',
    status: 'closed',
    closesAt: new Date('2025-12-01T00:00:00.000Z'),
    questions: [
      {
        seedKey: 'sample-question-support-resource',
        prompt: 'Which support resource did you use during the term?',
        type: 'single_choice',
        options: ['Academic advising', 'Counseling', 'Peer mentoring']
      },
      {
        seedKey: 'sample-question-workload',
        prompt: 'What helped you manage your workload?',
        type: 'text'
      }
    ]
  }
];

const responseDefinitions = [
  {
    seedKey: 'sample-response-campus-user-one',
    userKey: 'sample-user-one',
    daysAgo: 12,
    answers: {
      'sample-question-library-frequency': { optionPosition: 2 },
      'sample-question-study-spaces': { optionPosition: 2 },
      'sample-question-learning-improvement': {
        text: 'More quiet study rooms during the afternoon would make it easier to focus between classes.'
      }
    }
  },
  {
    seedKey: 'sample-response-campus-user-two',
    userKey: 'sample-user-two',
    daysAgo: 7,
    answers: {
      'sample-question-library-frequency': { optionPosition: 1 },
      'sample-question-study-spaces': { optionPosition: 3 },
      'sample-question-learning-improvement': {
        text: 'I would like longer library hours and more power outlets near the desks.'
      }
    }
  },
  {
    seedKey: 'sample-response-campus-user-three',
    userKey: 'sample-user-three',
    daysAgo: 2,
    answers: {
      'sample-question-library-frequency': { optionPosition: 3 },
      'sample-question-study-spaces': { optionPosition: 1 },
      'sample-question-learning-improvement': {
        text: 'Adding more group project rooms with display screens would help our classes.'
      }
    }
  }
];

function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

async function upsertBySeedKey(Model, record) {
  return Model.findOneAndUpdate(
    { seedKey: record.seedKey },
    { $set: record },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

async function upsertSampleUser(definition, passwordHash) {
  const existingByKey = await User.findOne({ seedKey: definition.seedKey });
  const existingByEmail = await User.findOne({ email: definition.email });

  if (existingByEmail && (!existingByKey || !existingByEmail._id.equals(existingByKey._id))) {
    throw new Error(
      'Sample email ' + definition.email +
      ' already belongs to a record without this seed key. Resolve the collision before seeding.'
    );
  }

  return upsertBySeedKey(User, {
    ...definition,
    password: passwordHash
  });
}

function keySet(records) {
  return new Set(records.map((record) => String(record._id)));
}

async function verifySeedState({
  users,
  surveys,
  questions,
  options,
  responses,
  answers,
  questionsByKey,
  optionsByKey,
  usersByKey,
  surveysByKey
}) {
  const expected = { users: 4, surveys: 4, questions: 9, options: 18, responses: 3, answers: 9 };
  const actual = {
    users: users.length,
    surveys: surveys.length,
    questions: questions.length,
    options: options.length,
    responses: responses.length,
    answers: answers.length
  };

  for (const name of Object.keys(expected)) {
    if (actual[name] !== expected[name]) {
      throw new Error('Expected ' + expected[name] + ' seeded ' + name + ', found ' + actual[name] + '.');
    }
  }

  const surveyById = new Map(surveys.map((survey) => [String(survey._id), survey]));
  const questionById = new Map(questions.map((question) => [String(question._id), question]));
  const optionById = new Map(options.map((option) => [String(option._id), option]));
  const responseById = new Map(responses.map((response) => [String(response._id), response]));
  const answersByResponseQuestion = new Set();

  for (const [surveyKey, survey] of surveysByKey) {
    if (!survey.owner.equals(usersByKey.get('sample-user-admin')._id)) {
      throw new Error('Survey ownership check failed for ' + surveyKey + '.');
    }
    if (survey.status === 'closed' && survey.closesAt >= new Date()) {
      throw new Error('The closed sample survey must have a past close date.');
    }
    if (survey.status !== 'closed' && survey.closesAt <= new Date()) {
      throw new Error('An open or draft sample survey must have a future close date.');
    }
  }

  const optionsByQuestion = new Map();
  for (const option of options) {
    const question = questionById.get(String(option.question));
    if (!question || question.type !== 'single_choice') {
      throw new Error('An option does not reference a single-choice question.');
    }
    const questionId = String(question._id);
    if (!optionsByQuestion.has(questionId)) optionsByQuestion.set(questionId, []);
    optionsByQuestion.get(questionId).push(option);
  }

  const questionsBySurvey = new Map();
  for (const question of questions) {
    const surveyId = String(question.survey);
    if (!questionsBySurvey.has(surveyId)) questionsBySurvey.set(surveyId, []);
    questionsBySurvey.get(surveyId).push(question);
    const questionOptions = optionsByQuestion.get(String(question._id)) || [];
    if (question.type === 'single_choice' && (questionOptions.length < 2 || questionOptions.length > 5)) {
      throw new Error('Each single-choice question must have between two and five options.');
    }
    if (question.type === 'text' && questionOptions.length !== 0) {
      throw new Error('Text questions must not have options.');
    }
  }

  for (const surveyQuestions of questionsBySurvey.values()) {
    surveyQuestions.sort((left, right) => left.position - right.position);
    surveyQuestions.forEach((question, index) => {
      if (question.position !== index + 1) {
        throw new Error('Question positions must be sequential within each survey.');
      }
      const questionOptions = optionsByQuestion.get(String(question._id)) || [];
      questionOptions.sort((left, right) => left.position - right.position);
      questionOptions.forEach((option, optionIndex) => {
        if (option.position !== optionIndex + 1) {
          throw new Error('Option positions must be sequential within each question.');
        }
      });
    });
  }

  for (const response of responses) {
    const survey = surveyById.get(String(response.survey));
    const user = users.find((candidate) => candidate._id.equals(response.user));
    if (!survey || !user) throw new Error('A response has a missing survey or user reference.');
    if (user.role === 'admin' || survey.owner.equals(response.user)) {
      throw new Error('A survey owner must not respond to their own survey.');
    }
    if (survey.status !== 'published') {
      throw new Error('Seed responses are allowed only for published surveys.');
    }
  }

  for (const answer of answers) {
    const response = responseById.get(String(answer.response));
    const question = questionById.get(String(answer.question));
    if (!response || !question) {
      throw new Error('An answer has a missing response or question reference.');
    }
    if (!question.survey.equals(response.survey)) {
      throw new Error('An answer question does not belong to its response survey.');
    }

    const uniqueKey = String(answer.response) + ':' + String(answer.question);
    if (answersByResponseQuestion.has(uniqueKey)) {
      throw new Error('A response contains duplicate answers for a question.');
    }
    answersByResponseQuestion.add(uniqueKey);

    if (question.type === 'single_choice') {
      const option = optionById.get(String(answer.option));
      if (!option || !option.question.equals(answer.question) || answer.text) {
        throw new Error('A single-choice answer must reference an option belonging to its question.');
      }
    } else if (question.type === 'text') {
      if (answer.option || !answer.text || !answer.text.trim()) {
        throw new Error('A text answer must contain text and must not reference an option.');
      }
    }
  }

  const draftOrClosed = [...surveysByKey.values()].filter(
    (survey) => survey.status === 'draft' || survey.status === 'closed'
  );
  const allResponsesForRestrictedSurveys = await Response.find({
    survey: { $in: draftOrClosed.map((survey) => survey._id) }
  }).select('_id');
  if (allResponsesForRestrictedSurveys.length > 0) {
    throw new Error('Draft and closed sample surveys must not have responses.');
  }

  const allSurveyIds = surveys.map((survey) => survey._id);
  const allSurveyResponses = await Response.find({ survey: { $in: allSurveyIds } }).select('survey user');
  const responsePairs = new Set();
  for (const response of allSurveyResponses) {
    const survey = surveyById.get(String(response.survey));
    if (survey && survey.owner.equals(response.user)) {
      throw new Error('The survey owner has a response to their own survey.');
    }
    const pair = String(response.survey) + ':' + String(response.user);
    if (responsePairs.has(pair)) throw new Error('Duplicate responses exist for one user and survey.');
    responsePairs.add(pair);
  }

  if (!surveysByKey.get('sample-survey-library-tools')) {
    throw new Error('The published survey without responses was not found.');
  }
  if (responses.some((response) => response.survey.equals(surveysByKey.get('sample-survey-library-tools')._id))) {
    throw new Error('The published survey intended to have no responses received a seeded response.');
  }
  if (questionsByKey.size !== 9 || optionsByKey.size !== 18) {
    throw new Error('Question or option lookup is incomplete.');
  }
}

async function runSeed() {
  const envPath = path.resolve(__dirname, '../.env');
  const envResult = dotenv.config({ path: envPath });
  if (envResult.error) {
    throw new Error(
      'backend/.env is missing. Copy backend/.env.example to backend/.env and set MONGODB_URI.'
    );
  }

  if (!process.env.MONGODB_URI && !process.env.MONGO_URI) {
    throw new Error('MongoDB URI is missing. Set MONGODB_URI in backend/.env.');
  }

  try {
    await connectDB();

    const models = [User, Survey, Question, SurveyOption, Response, Answer];
    await Promise.all(models.map((Model) => Model.init()));

    const passwordHashes = await Promise.all(
      userDefinitions.map(() => bcrypt.hash(SAMPLE_PASSWORD, BCRYPT_ROUNDS))
    );
    const users = [];
    const usersByKey = new Map();
    for (let index = 0; index < userDefinitions.length; index += 1) {
      const user = await upsertSampleUser(userDefinitions[index], passwordHashes[index]);
      users.push(user);
      usersByKey.set(user.seedKey, user);
    }
    const validPasswordHashes = await Promise.all(
      users.map((user) => bcrypt.compare(SAMPLE_PASSWORD, user.password))
    );
    if (validPasswordHashes.some((valid) => !valid)) {
      throw new Error('At least one sample password hash did not verify.');
    }

    const now = new Date();
    const surveys = [];
    const surveysByKey = new Map();
    for (const definition of surveyDefinitions) {
      const surveyRecord = {
        seedKey: definition.seedKey,
        title: definition.title,
        description: definition.description,
        owner: usersByKey.get('sample-user-admin')._id,
        status: definition.status,
        closesAt: definition.closesAt || addDays(now, definition.closeInDays)
      };
      const survey = await upsertBySeedKey(Survey, surveyRecord);
      surveys.push(survey);
      surveysByKey.set(survey.seedKey, survey);
    }

    const questions = [];
    const questionsByKey = new Map();
    for (const surveyDefinition of surveyDefinitions) {
      const survey = surveysByKey.get(surveyDefinition.seedKey);
      for (let index = 0; index < surveyDefinition.questions.length; index += 1) {
        const definition = surveyDefinition.questions[index];
        const question = await upsertBySeedKey(Question, {
          seedKey: definition.seedKey,
          survey: survey._id,
          prompt: definition.prompt,
          type: definition.type,
          position: index + 1
        });
        questions.push(question);
        questionsByKey.set(question.seedKey, question);
      }
    }

    const options = [];
    const optionsByKey = new Map();
    for (const surveyDefinition of surveyDefinitions) {
      for (const questionDefinition of surveyDefinition.questions) {
        if (questionDefinition.type !== 'single_choice') continue;
        const question = questionsByKey.get(questionDefinition.seedKey);
        for (let index = 0; index < questionDefinition.options.length; index += 1) {
          const seedKey = questionDefinition.seedKey + '-option-' + (index + 1);
          const option = await upsertBySeedKey(SurveyOption, {
            seedKey,
            question: question._id,
            text: questionDefinition.options[index],
            position: index + 1
          });
          options.push(option);
          optionsByKey.set(seedKey, option);
        }
      }
    }

    const campusSurvey = surveysByKey.get('sample-survey-campus-life');
    const responses = [];
    const responsesByKey = new Map();
    for (const definition of responseDefinitions) {
      const user = usersByKey.get(definition.userKey);
      const response = await upsertBySeedKey(Response, {
        seedKey: definition.seedKey,
        survey: campusSurvey._id,
        user: user._id,
        submittedAt: addDays(now, -definition.daysAgo)
      });
      responses.push(response);
      responsesByKey.set(definition.seedKey, response);
    }

    const answers = [];
    for (const definition of responseDefinitions) {
      const response = responsesByKey.get(definition.seedKey);
      for (const [questionKey, answerDefinition] of Object.entries(definition.answers)) {
        const question = questionsByKey.get(questionKey);
        if (!question || !question.survey.equals(campusSurvey._id)) {
          throw new Error('Sample answer points to an unknown campus survey question: ' + questionKey);
        }

        const answerRecord = {
          seedKey: definition.seedKey + '-' + questionKey,
          response: response._id,
          question: question._id
        };

        if (question.type === 'single_choice') {
          const optionKey = questionKey + '-option-' + answerDefinition.optionPosition;
          const option = optionsByKey.get(optionKey);
          if (!option || !option.question.equals(question._id)) {
            throw new Error('Sample choice does not belong to question ' + questionKey + '.');
          }
          answerRecord.option = option._id;
        } else {
          answerRecord.text = answerDefinition.text;
        }

        answers.push(await upsertBySeedKey(Answer, answerRecord));
      }
    }

    await verifySeedState({
      users,
      surveys,
      questions,
      options,
      responses,
      answers,
      questionsByKey,
      optionsByKey,
      usersByKey,
      surveysByKey
    });

    console.log('Seed complete. Records upserted:');
    console.log('Users: 4');
    console.log('Surveys: 4');
    console.log('Questions: 9');
    console.log('Options: 18');
    console.log('Responses: 3');
    console.log('Answers: 9');
  } finally {
    await mongoose.disconnect();
  }
}

runSeed().catch((error) => {
  console.error('Seed failed: ' + error.message);
  process.exitCode = 1;
});
