const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { createApp } = require('../server');

const NOW = new Date('2026-12-09T10:00:00.000Z');
const USER = '64b000000000000000000001';
const OTHER_USER = '64b000000000000000000002';
const OWNER = '64b000000000000000000003';
const SURVEY = '64b000000000000000000010';
const DRAFT_SURVEY = '64b000000000000000000011';
const CLOSED_SURVEY = '64b000000000000000000012';
const CHOICE_QUESTION = '64b000000000000000000020';
const TEXT_QUESTION = '64b000000000000000000021';
const OTHER_CHOICE_QUESTION = '64b000000000000000000022';
const OPTION_ONE = '64b000000000000000000030';
const OPTION_TWO = '64b000000000000000000031';
const OTHER_OPTION = '64b000000000000000000032';

function same(left, right) {
  if (left == null || right == null) return left == null && right == null;
  return String(left._id || left) === String(right._id || right);
}

function matches(record, query) {
  return Object.entries(query).every(([key, expected]) => {
    const actual = record[key];
    if (expected && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
      return Object.entries(expected).every(([operator, value]) => {
        if (operator === '$in') return value.some((entry) => same(actual, entry));
        if (operator === '$nin') return !value.some((entry) => same(actual, entry));
        if (operator === '$ne') return !same(actual, value);
        if (operator === '$gt') return new Date(actual).getTime() > new Date(value).getTime();
        if (operator === '$lte') return new Date(actual).getTime() <= new Date(value).getTime();
        return false;
      });
    }
    return same(actual, expected);
  });
}

function createModels() {
  let serial = 100;
  const surveys = [
    { _id: SURVEY, title: 'Campus survey', description: 'Tell us what you think.', owner: OWNER, status: 'published', closesAt: new Date(NOW.getTime() + 86400000) },
    { _id: DRAFT_SURVEY, title: 'Draft survey', owner: OWNER, status: 'draft', closesAt: new Date(NOW.getTime() + 86400000) },
    { _id: CLOSED_SURVEY, title: 'Closed survey', owner: OWNER, status: 'closed', closesAt: new Date(NOW.getTime() + 86400000) }
  ];
  const questions = [
    { _id: CHOICE_QUESTION, survey: SURVEY, prompt: 'Choose one', type: 'single_choice', position: 1 },
    { _id: TEXT_QUESTION, survey: SURVEY, prompt: 'Write something', type: 'text', position: 2 },
    { _id: OTHER_CHOICE_QUESTION, survey: SURVEY, prompt: 'Another choice', type: 'single_choice', position: 3 }
  ];
  const options = [
    { _id: OPTION_ONE, question: CHOICE_QUESTION, text: 'Option one', position: 1 },
    { _id: OPTION_TWO, question: CHOICE_QUESTION, text: 'Option two', position: 2 },
    { _id: OTHER_OPTION, question: OTHER_CHOICE_QUESTION, text: 'Other question option', position: 1 }
  ];
  const responses = [];
  const answers = [];

  const Survey = {
    findById: async (id) => surveys.find((item) => same(item._id, id)) || null,
    find: async (query) => surveys.filter((item) => matches(item, query)),
    updateMany: async (query, update) => {
      for (const survey of surveys.filter((item) => matches(item, query))) {
        Object.assign(survey, update.$set);
      }
    }
  };
  const Question = {
    find: async (query) => questions.filter((item) => matches(item, query))
  };
  const SurveyOption = {
    find: async (query) => options.filter((item) => matches(item, query))
  };
  const Response = {
    findOne: async (query) => responses.find((item) => matches(item, query)) || null,
    findById: async (id) => responses.find((item) => same(item._id, id)) || null,
    find: async (query) => responses.filter((item) => matches(item, query)),
    create: async (data) => {
      if (responses.some((item) => same(item.survey, data.survey) && same(item.user, data.user))) {
        const error = new Error('duplicate key');
        error.code = 11000;
        throw error;
      }
      const response = { _id: '64b000000000000000000' + String(serial++).padStart(3, '0'), ...data };
      responses.push(response);
      return response;
    },
    deleteOne: async ({ _id }) => {
      const index = responses.findIndex((item) => same(item._id, _id));
      if (index >= 0) responses.splice(index, 1);
    }
  };
  const Answer = {
    find: async (query) => answers.filter((item) => matches(item, query)),
    insertMany: async (docs) => {
      const inserted = docs.map((doc) => ({
        _id: '64b000000000000000000' + String(serial++).padStart(3, '0'),
        ...doc
      }));
      answers.push(...inserted);
      return inserted;
    },
    deleteMany: async (query) => {
      for (let index = answers.length - 1; index >= 0; index -= 1) {
        if (matches(answers[index], query)) answers.splice(index, 1);
      }
    },
    bulkWrite: async (operations) => {
      for (const { updateOne } of operations) {
        let answer = answers.find((item) => matches(item, updateOne.filter));
        if (!answer && updateOne.upsert) {
          answer = { _id: '64b000000000000000000' + String(serial++).padStart(3, '0'), ...updateOne.filter };
          answers.push(answer);
        }
        if (answer) {
          Object.assign(answer, updateOne.update.$set);
          for (const key of Object.keys(updateOne.update.$unset || {})) delete answer[key];
        }
      }
    }
  };

  return { models: { Survey, Question, SurveyOption, Response, Answer }, data: { surveys, questions, options, responses, answers } };
}

async function withApi(callback, options = {}) {
  const db = createModels();
  let now = new Date(NOW);
  const app = createApp({
    ...db.models,
    clock: () => new Date(now),
    authMiddleware(req, res, next) {
      const requestedUser = req.get('x-test-user');
      if (requestedUser) req.user = { _id: requestedUser };
      next();
    }
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  try {
    await callback({
      db,
      setNow(value) { now = new Date(value); },
      async request(path, { method = 'GET', body, user = USER } = {}) {
        const headers = {};
        if (user) headers['x-test-user'] = user;
        if (body !== undefined) headers['content-type'] = 'application/json';
        const response = await fetch(baseUrl + '/api' + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body)
        });
        return { status: response.status, body: await response.json() };
      }
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

const validAnswers = [
  { questionId: CHOICE_QUESTION, optionId: OPTION_TWO },
  { questionId: TEXT_QUESTION, text: ' My feedback ' },
  { questionId: OTHER_CHOICE_QUESTION, optionId: OTHER_OPTION }
];

async function submitValid(request) {
  const result = await request('/surveys/' + SURVEY + '/responses', {
    method: 'POST',
    body: { answers: validAnswers }
  });
  assert.equal(result.status, 201);
  return result.body.response;
}

test('submits a valid response with existing references and trims optional text', async () => {
  await withApi(async ({ request, db }) => {
    const result = await request('/surveys/' + SURVEY + '/responses', {
      method: 'POST',
      body: { answers: validAnswers }
    });
    assert.equal(result.status, 201);
    assert.equal(db.data.responses.length, 1);
    assert.equal(String(db.data.responses[0].user), USER);
    assert.equal(String(db.data.responses[0].survey), SURVEY);
    assert.equal(db.data.answers.length, 3);
    const textAnswer = db.data.answers.find((answer) => same(answer.question, TEXT_QUESTION));
    assert.equal(textAnswer.text, 'My feedback');
    assert.equal(textAnswer.option, undefined);
  });
});

test('lists open surveys and returns ordered response choices', async () => {
  await withApi(async ({ request }) => {
    const available = await request('/surveys/available');
    assert.equal(available.status, 200);
    assert.equal(available.body.surveys.length, 1);
    assert.equal(available.body.surveys[0].id, SURVEY);
    assert.equal(available.body.surveys[0].responseId, null);

    const form = await request('/surveys/' + SURVEY + '/respond');
    assert.equal(form.status, 200);
    assert.deepEqual(
      form.body.survey.questions[0].options.map((option) => option.id),
      [OPTION_ONE, OPTION_TWO]
    );
  });
});

test('requires every single-choice answer', async () => {
  await withApi(async ({ request }) => {
    const result = await request('/surveys/' + SURVEY + '/responses', {
      method: 'POST',
      body: { answers: [{ questionId: TEXT_QUESTION, text: 'Feedback' }] }
    });
    assert.equal(result.status, 400);
    assert.match(result.body.error, /single-choice/i);
  });
});

test('rejects an option that belongs to a different question', async () => {
  await withApi(async ({ request }) => {
    const result = await request('/surveys/' + SURVEY + '/responses', {
      method: 'POST',
      body: {
        answers: [
          { questionId: CHOICE_QUESTION, optionId: OTHER_OPTION },
          { questionId: OTHER_CHOICE_QUESTION, optionId: OTHER_OPTION }
        ]
      }
    });
    assert.equal(result.status, 400);
    assert.match(result.body.error, /does not belong/i);
  });
});

test('prevents a second response for the same survey and user', async () => {
  await withApi(async ({ request }) => {
    const created = await submitValid(request);
    const result = await request('/surveys/' + SURVEY + '/responses', {
      method: 'POST',
      body: { answers: validAnswers }
    });
    assert.equal(result.status, 409);
    const available = await request('/surveys/available');
    assert.equal(available.body.surveys[0].responseId, created.id);
    const ownResponse = await request('/surveys/' + SURVEY + '/my-response');
    assert.equal(ownResponse.status, 200);
    assert.equal(ownResponse.body.response.id, created.id);
  });
});

test('rejects draft and closed surveys', async () => {
  await withApi(async ({ request }) => {
    for (const surveyId of [DRAFT_SURVEY, CLOSED_SURVEY]) {
      const result = await request('/surveys/' + surveyId + '/responses', {
        method: 'POST',
        body: { answers: [] }
      });
      assert.equal(result.status, 409);
    }
  });
});

test('rejects survey owners and unauthenticated users', async () => {
  await withApi(async ({ request }) => {
    const ownerResult = await request('/surveys/' + SURVEY + '/responses', {
      method: 'POST',
      user: OWNER,
      body: { answers: validAnswers }
    });
    assert.equal(ownerResult.status, 403);
    const anonymousResult = await request('/surveys/available', { user: null });
    assert.equal(anonymousResult.status, 401);
  });
});

test('allows an owner to edit within two minutes and preserves submittedAt', async () => {
  await withApi(async ({ request, db }) => {
    const created = await submitValid(request);
    const originalTimestamp = db.data.responses[0].submittedAt;
    const result = await request('/responses/' + created.id, {
      method: 'PUT',
      body: { answers: [
        { questionId: CHOICE_QUESTION, optionId: OPTION_ONE },
        { questionId: TEXT_QUESTION, text: 'Updated feedback' },
        { questionId: OTHER_CHOICE_QUESTION, optionId: OTHER_OPTION }
      ] }
    });
    assert.equal(result.status, 200);
    assert.equal(new Date(db.data.responses[0].submittedAt).getTime(), new Date(originalTimestamp).getTime());
    const textAnswer = db.data.answers.find((answer) => same(answer.question, TEXT_QUESTION));
    assert.equal(textAnswer.text, 'Updated feedback');
  });
});

test('blocks edits after two minutes', async () => {
  await withApi(async ({ request, setNow }) => {
    const created = await submitValid(request);
    setNow(NOW.getTime() + 120001);
    const result = await request('/responses/' + created.id, {
      method: 'PUT',
      body: { answers: validAnswers }
    });
    assert.equal(result.status, 403);
    assert.match(result.body.error, /window has expired/i);
  });
});

test('does not allow another user to edit a response', async () => {
  await withApi(async ({ request }) => {
    const created = await submitValid(request);
    const result = await request('/responses/' + created.id, {
      method: 'PUT',
      user: OTHER_USER,
      body: { answers: validAnswers }
    });
    assert.equal(result.status, 404);
  });
});

test('blocks edits after the survey closes', async () => {
  await withApi(async ({ request, db }) => {
    const created = await submitValid(request);
    db.data.surveys.find((survey) => same(survey._id, SURVEY)).status = 'closed';
    const result = await request('/responses/' + created.id, {
      method: 'PUT',
      body: { answers: validAnswers }
    });
    assert.equal(result.status, 409);
  });
});

test('blocks edits when a published survey has passed its closing time', async () => {
  await withApi(async ({ request, db, setNow }) => {
    const created = await submitValid(request);
    const survey = db.data.surveys.find((item) => same(item._id, SURVEY));
    survey.closesAt = new Date(NOW.getTime() + 1000);
    setNow(NOW.getTime() + 1001);
    const result = await request('/responses/' + created.id, {
      method: 'PUT',
      body: { answers: validAnswers }
    });
    assert.equal(result.status, 409);
    assert.match(result.body.error, /not accepting responses/i);
  });
});
