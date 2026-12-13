const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { createApp } = require('../server');

const NOW = new Date('2026-12-10T12:00:00.000Z');
const OWNER = '64b000000000000000000001';
const OTHER_USER = '64b000000000000000000002';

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
        if (operator === '$lte') return new Date(actual).getTime() <= new Date(value).getTime();
        if (operator === '$gt') return new Date(actual).getTime() > new Date(value).getTime();
        return false;
      });
    }
    return same(actual, expected);
  });
}

function createModels() {
  let serial = 100;
  function id() {
    return '64b000000000000000000' + String(serial++).padStart(3, '0');
  }
  const surveys = [];
  const questions = [];
  const options = [];
  const responses = [];

  const Survey = {
    findById: async (surveyId) => surveys.find((item) => same(item._id, surveyId)) || null,
    find: async (query) => surveys.filter((item) => matches(item, query)),
    create: async (data) => {
      const survey = { _id: id(), ...data, createdAt: new Date(NOW), updatedAt: new Date(NOW), async save() {} };
      surveys.push(survey);
      return survey;
    },
    updateMany: async (query, update) => {
      for (const survey of surveys.filter((item) => matches(item, query))) {
        Object.assign(survey, update.$set || {});
      }
    },
    deleteOne: async (query) => {
      const index = surveys.findIndex((item) => matches(item, query));
      if (index >= 0) surveys.splice(index, 1);
    }
  };
  const Question = {
    find: async (query) => questions.filter((item) => matches(item, query)),
    findById: async (questionId) => questions.find((item) => same(item._id, questionId)) || null,
    countDocuments: async (query) => questions.filter((item) => matches(item, query)).length,
    countDocuments: async (query) => questions.filter((item) => matches(item, query)).length,
    create: async (data) => {
      const question = { _id: id(), ...data, async save() {} };
      questions.push(question);
      return question;
    },
    updateMany: async (query, update) => {
      for (const question of questions.filter((item) => matches(item, query))) {
        if (update.$inc) {
          for (const [field, amount] of Object.entries(update.$inc)) question[field] += amount;
        }
      }
    },
    updateOne: async (query, update) => {
      const question = questions.find((item) => matches(item, query));
      if (question) Object.assign(question, update.$set || {});
    },
    deleteOne: async (query) => {
      const index = questions.findIndex((item) => matches(item, query));
      if (index >= 0) questions.splice(index, 1);
    },
    deleteMany: async (query) => {
      for (let index = questions.length - 1; index >= 0; index -= 1) {
        if (matches(questions[index], query)) questions.splice(index, 1);
      }
    }
  };
  const SurveyOption = {
    find: async (query) => options.filter((item) => matches(item, query)),
    findById: async (optionId) => options.find((item) => same(item._id, optionId)) || null,
    create: async (data) => {
      const option = { _id: id(), ...data, async save() {} };
      options.push(option);
      return option;
    },
    insertMany: async (docs) => docs.map((doc) => {
      const option = { _id: id(), ...doc, async save() {} };
      options.push(option);
      return option;
    }),
    deleteOne: async (query) => {
      const index = options.findIndex((item) => matches(item, query));
      if (index >= 0) options.splice(index, 1);
    },
    deleteMany: async (query) => {
      for (let index = options.length - 1; index >= 0; index -= 1) {
        if (matches(options[index], query)) options.splice(index, 1);
      }
    }
  };
  const Response = {
    countDocuments: async (query) => responses.filter((item) => matches(item, query)).length
  };

  return {
    models: { Survey, Question, SurveyOption, Response },
    data: { surveys, questions, options, responses }
  };
}

async function withApi(callback) {
  const db = createModels();
  let now = new Date(NOW);
  const app = createApp({
    ...db.models,
    clock: () => new Date(now),
    authMiddleware(req, res, next) {
      const userId = req.get('x-test-user');
      if (userId) req.user = { _id: userId };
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
      async request(path, { method = 'GET', body, user = OWNER } = {}) {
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

function futureDate(offset = 60 * 60 * 1000) {
  return new Date(NOW.getTime() + offset).toISOString();
}

async function createSurvey(request, body = {}) {
  const result = await request('/surveys', {
    method: 'POST',
    body: { title: 'Student Experience', closesAt: futureDate(), ...body }
  });
  assert.equal(result.status, 201);
  return result.body.survey;
}

async function addChoiceQuestion(request, surveyId, options = ['Option A', 'Option B']) {
  const result = await request('/surveys/' + surveyId + '/questions', {
    method: 'POST',
    body: { prompt: 'Choose one', type: 'single_choice', options }
  });
  return result;
}

test('creates draft surveys owned by the authenticated user', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    assert.equal(survey.status, 'draft');
    assert.equal(survey.owner, OWNER);
    assert.equal(survey.title, 'Student Experience');
    assert.equal(survey.questions.length, 0);
  });
});

test('validates required title and a future closing date', async () => {
  await withApi(async ({ request }) => {
    assert.equal((await request('/surveys', {
      method: 'POST',
      body: { title: ' ', closesAt: futureDate() }
    })).status, 400);
    assert.equal((await request('/surveys', {
      method: 'POST',
      body: { title: 'Past survey', closesAt: new Date(NOW.getTime() - 1).toISOString() }
    })).status, 400);
    assert.equal((await request('/surveys', {
      method: 'POST',
      body: { title: 'Bad date', closesAt: 'not-a-date' }
    })).status, 400);
  });
});

test('creates single-choice and text questions while enforcing option counts', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    assert.equal((await addChoiceQuestion(request, survey.id, ['Only one'])).status, 400);
    assert.equal((await addChoiceQuestion(request, survey.id, ['1', '2', '3', '4', '5', '6'])).status, 400);

    const choice = await addChoiceQuestion(request, survey.id);
    assert.equal(choice.status, 201);
    assert.equal(choice.body.question.type, 'single_choice');
    assert.equal(choice.body.question.options.length, 2);

    const text = await request('/surveys/' + survey.id + '/questions', {
      method: 'POST',
      body: { prompt: 'Anything else?', type: 'text' }
    });
    assert.equal(text.status, 201);
    assert.equal(text.body.question.type, 'text');
    assert.deepEqual(text.body.question.options, []);
    const textWithOptions = await request('/surveys/' + survey.id + '/questions', {
      method: 'POST',
      body: { prompt: 'Invalid text', type: 'text', options: ['No', 'Options'] }
    });
    assert.equal(textWithOptions.status, 400);
  });
});

test('edits and deletes questions/options and enforces option minimum/maximum', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    const created = await addChoiceQuestion(request, survey.id);
    const question = created.body.question;
    const changed = await request('/questions/' + question.id, {
      method: 'PUT',
      body: { prompt: 'Updated prompt' }
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.question.prompt, 'Updated prompt');

    const addThird = await request('/questions/' + question.id + '/options', {
      method: 'POST',
      body: { text: 'Option C' }
    });
    assert.equal(addThird.status, 201);
    for (const text of ['D', 'E']) {
      assert.equal((await request('/questions/' + question.id + '/options', {
        method: 'POST',
        body: { text }
      })).status, 201);
    }
    assert.equal((await request('/questions/' + question.id + '/options', {
      method: 'POST',
      body: { text: 'Too many' }
    })).status, 400);

    const last = addThird.body.option;
    assert.equal((await request('/options/' + last.id, {
      method: 'PUT',
      body: { text: 'Edited option' }
    })).body.option.text, 'Edited option');
    assert.equal((await request('/options/' + last.id, { method: 'DELETE' })).status, 200);

    let remainingOptions = (await request('/surveys/' + survey.id)).body.survey.questions[0].options;
    for (const option of remainingOptions.slice(0, 2)) {
      assert.equal((await request('/options/' + option.id, { method: 'DELETE' })).status, 200);
    }
    remainingOptions = (await request('/surveys/' + survey.id)).body.survey.questions[0].options;
    assert.equal((await request('/options/' + remainingOptions[0].id, { method: 'DELETE' })).status, 400);

    assert.equal((await request('/questions/' + question.id, { method: 'DELETE' })).status, 200);
    assert.equal((await request('/surveys/' + survey.id)).body.survey.questions.length, 0);
  });
});

test('allows question type changes while keeping type-specific options valid', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    const text = await request('/surveys/' + survey.id + '/questions', {
      method: 'POST',
      body: { prompt: 'Free response', type: 'text' }
    });
    const choice = await request('/questions/' + text.body.question.id, {
      method: 'PUT',
      body: { prompt: 'Choose', type: 'single_choice', options: ['A', 'B'] }
    });
    assert.equal(choice.status, 200);
    assert.equal(choice.body.question.type, 'single_choice');
    assert.equal(choice.body.question.options.length, 2);

    const backToText = await request('/questions/' + text.body.question.id, {
      method: 'PUT',
      body: { prompt: 'Free response again', type: 'text' }
    });
    assert.equal(backToText.status, 200);
    assert.equal(backToText.body.question.options.length, 0);

    const invalid = await request('/questions/' + text.body.question.id, {
      method: 'PUT',
      body: { prompt: 'Invalid choice', type: 'single_choice', options: ['Only one'] }
    });
    assert.equal(invalid.status, 400);
  });
});

test('only the survey owner can view drafts or manage surveys and questions', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    assert.equal((await request('/surveys/' + survey.id, { user: OTHER_USER })).status, 404);
    assert.equal((await request('/surveys/' + survey.id, { user: OTHER_USER, method: 'PUT', body: { title: 'No' } })).status, 403);
    assert.equal((await request('/surveys/' + survey.id, { user: OTHER_USER, method: 'DELETE' })).status, 403);
    assert.equal((await request('/surveys/' + survey.id + '/publish', {
      user: OTHER_USER,
      method: 'POST'
    })).status, 403);
    assert.equal((await request('/surveys/' + survey.id + '/questions', {
      user: OTHER_USER,
      method: 'POST',
      body: { prompt: 'Question', type: 'text' }
    })).status, 403);
  });
});

test('publishes only a valid draft with questions and makes it visible', async () => {
  await withApi(async ({ request, db }) => {
    const survey = await createSurvey(request);
    assert.equal((await request('/surveys/' + survey.id + '/publish', { method: 'POST' })).status, 400);

    const question = await addChoiceQuestion(request, survey.id);
    assert.equal(question.status, 201);
    const published = await request('/surveys/' + survey.id + '/publish', { method: 'POST' });
    assert.equal(published.status, 200);
    assert.equal(published.body.survey.status, 'published');

    const visible = await request('/surveys/' + survey.id, { user: OTHER_USER });
    assert.equal(visible.status, 200);
    assert.equal(visible.body.isOwner, false);

    db.data.surveys[0].status = 'closed';
    assert.equal((await request('/surveys/' + survey.id + '/publish', { method: 'POST' })).status, 409);
  });
});

test('rejects publishing a single-choice question without valid options', async () => {
  await withApi(async ({ request, db }) => {
    const survey = await createSurvey(request);
    db.data.questions.push({
      _id: '64b000000000000000000050',
      survey: survey.id,
      prompt: 'Broken choice',
      type: 'single_choice',
      position: 1
    });
    const result = await request('/surveys/' + survey.id + '/publish', { method: 'POST' });
    assert.equal(result.status, 400);
    assert.match(result.body.error, /between 2 and 5 options/i);
  });
});

test('allows an owner to update and close a published survey', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    await addChoiceQuestion(request, survey.id);
    await request('/surveys/' + survey.id + '/publish', { method: 'POST' });
    const update = await request('/surveys/' + survey.id, {
      method: 'PUT',
      body: { title: 'New title', closesAt: futureDate(2 * 60 * 60 * 1000) }
    });
    assert.equal(update.status, 200);
    assert.equal(update.body.survey.title, 'New title');

    assert.equal((await request('/surveys/' + survey.id + '/close', {
      method: 'POST',
      user: OTHER_USER
    })).status, 403);
    const closed = await request('/surveys/' + survey.id + '/close', { method: 'POST' });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.survey.status, 'closed');
  });
});

test('automatically closes published surveys after the closing date', async () => {
  await withApi(async ({ request, setNow }) => {
    const survey = await createSurvey(request);
    await addChoiceQuestion(request, survey.id);
    await request('/surveys/' + survey.id + '/publish', { method: 'POST' });
    setNow(NOW.getTime() + 60 * 60 * 1000 + 1);
    const result = await request('/surveys');
    assert.equal(result.status, 200);
    assert.equal(result.body.surveys[0].status, 'closed');
  });
});

test('blocks question changes and survey deletion when responses exist', async () => {
  await withApi(async ({ request, db }) => {
    const survey = await createSurvey(request);
    const question = await addChoiceQuestion(request, survey.id);
    db.data.responses.push({ _id: '64b000000000000000000060', survey: survey.id, user: OTHER_USER });
    assert.equal((await request('/surveys/' + survey.id + '/questions', {
      method: 'POST',
      body: { prompt: 'Cannot add', type: 'text' }
    })).status, 409);
    assert.equal((await request('/questions/' + question.body.question.id, {
      method: 'PUT',
      body: { prompt: 'Cannot edit' }
    })).status, 409);
    assert.equal((await request('/questions/' + question.body.question.id, { method: 'DELETE' })).status, 409);
    assert.equal((await request('/surveys/' + survey.id + '/questions/reorder', {
      method: 'PUT',
      body: { questionIds: [question.body.question.id] }
    })).status, 409);
    assert.equal((await request('/surveys/' + survey.id, { method: 'DELETE' })).status, 409);
  });
});

test('reorders questions and only accepts a complete, unique order', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    const first = await request('/surveys/' + survey.id + '/questions', {
      method: 'POST',
      body: { prompt: 'First', type: 'text' }
    });
    const second = await request('/surveys/' + survey.id + '/questions', {
      method: 'POST',
      body: { prompt: 'Second', type: 'text' }
    });
    const invalid = await request('/surveys/' + survey.id + '/questions/reorder', {
      method: 'PUT',
      body: { questionIds: [first.body.question.id] }
    });
    assert.equal(invalid.status, 400);
    const reordered = await request('/surveys/' + survey.id + '/questions/reorder', {
      method: 'PUT',
      body: { questionIds: [second.body.question.id, first.body.question.id] }
    });
    assert.equal(reordered.status, 200);
    assert.deepEqual(
      reordered.body.survey.questions.map((question) => question.prompt),
      ['Second', 'First']
    );
  });
});

test('lists only the authenticated owner’s surveys and deletes empty surveys', async () => {
  await withApi(async ({ request }) => {
    const survey = await createSurvey(request);
    assert.equal((await request('/surveys', { user: OTHER_USER })).body.surveys.length, 0);
    assert.equal((await request('/surveys/' + survey.id, { method: 'DELETE' })).status, 200);
    assert.equal((await request('/surveys')).body.surveys.length, 0);
  });
});

test('keeps seeded surveys read-only', async () => {
  await withApi(async ({ request, db }) => {
    const survey = await createSurvey(request);
    db.data.surveys[0].seedKey = 'existing-seed';
    assert.equal((await request('/surveys/' + survey.id, {
      method: 'PUT',
      body: { title: 'Changed seed' }
    })).status, 409);
    assert.equal((await request('/surveys/' + survey.id, { method: 'DELETE' })).status, 409);
  });
});
