const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createApp } = require('../server');

const SECRET = 'a-test-signing-secret-that-is-long-enough';
const USER_ID = '64b000000000000000000001';

function query(value) {
  return {
    select() {
      return Promise.resolve(value);
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    }
  };
}

function createUserModel() {
  const users = [];
  let nextId = 2;
  return {
    users,
    findOne(filter) {
      return query(users.find((user) => user.email === filter.email) || null);
    },
    findById(id) {
      return query(users.find((user) => String(user._id) === String(id)) || null);
    },
    async create(data) {
      const user = {
        _id: users.length ? '64b000000000000000000' + String(nextId++).padStart(3, '0') : USER_ID,
        tokenVersion: 0,
        ...data,
        async save() {}
      };
      users.push(user);
      return user;
    }
  };
}

async function withApi(callback, options = {}) {
  const User = createUserModel();
  const app = createApp({ User, jwtSecret: SECRET, ...options });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  try {
    await callback({
      User,
      async request(path, { method = 'GET', body, token, authHeader } = {}) {
        const headers = {};
        if (token) headers.authorization = 'Bearer ' + token;
        if (authHeader) headers.authorization = authHeader;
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

async function register(request, overrides = {}) {
  return request('/auth/register', {
    method: 'POST',
    body: {
      name: 'Survey Respondent',
      email: 'person@example.com',
      password: 'SurveyPass123',
      ...overrides
    }
  });
}

test('registers a user with a normalized email and never returns the password hash', async () => {
  await withApi(async ({ request, User }) => {
    const result = await register(request, { email: '  PERSON@EXAMPLE.COM  ' });
    assert.equal(result.status, 201);
    assert.deepEqual(result.body.user, {
      id: USER_ID,
      name: 'Survey Respondent',
      email: 'person@example.com',
      role: 'user'
    });
    assert.equal(Object.prototype.hasOwnProperty.call(result.body.user, 'password'), false);
    assert.notEqual(User.users[0].password, 'SurveyPass123');
    assert.equal(await bcrypt.compare('SurveyPass123', User.users[0].password), true);
  });
});

test('rejects duplicate email and invalid registration values', async () => {
  await withApi(async ({ request }) => {
    assert.equal((await register(request)).status, 201);
    assert.equal((await register(request, { email: 'PERSON@example.com' })).status, 409);
    assert.equal((await register(request, { password: 'short1' })).status, 400);
    assert.equal((await register(request, { password: 'passwordonly' })).status, 400);
    assert.equal((await register(request, { email: 'not-an-email' })).status, 400);
    assert.equal((await register(request, { name: '   ' })).status, 400);
  });
});

test('logs in with a signed 30-minute JWT and rejects invalid credentials', async () => {
  await withApi(async ({ request }) => {
    await register(request);
    const result = await request('/auth/login', {
      method: 'POST',
      body: { email: 'PERSON@example.com', password: 'SurveyPass123' }
    });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.user, {
      id: USER_ID,
      name: 'Survey Respondent',
      email: 'person@example.com',
      role: 'user'
    });
    const payload = jwt.verify(result.body.token, SECRET);
    assert.equal(payload.sub, USER_ID);
    assert.equal(payload.exp - payload.iat, 1800);
    assert.equal(Object.prototype.hasOwnProperty.call(result.body.user, 'password'), false);

    const invalid = await request('/auth/login', {
      method: 'POST',
      body: { email: 'person@example.com', password: 'WrongPass123' }
    });
    assert.equal(invalid.status, 401);
    assert.match(invalid.body.error, /invalid email or password/i);
  });
});

test('protects authenticated endpoints and rejects missing, malformed, and expired JWTs', async () => {
  await withApi(async ({ request }) => {
    const absent = await request('/auth/me');
    assert.equal(absent.status, 401);
    const protectedFeature = await request('/surveys/available');
    assert.equal(protectedFeature.status, 401);
    const malformed = await request('/auth/me', { authHeader: 'Bearer not-a-token' });
    assert.equal(malformed.status, 401);
    const expiredToken = jwt.sign(
      { tokenVersion: 0 },
      SECRET,
      { subject: USER_ID, expiresIn: -1 }
    );
    const expired = await request('/auth/me', { token: expiredToken });
    assert.equal(expired.status, 401);

    await register(request);
    const login = await request('/auth/login', {
      method: 'POST',
      body: { email: 'person@example.com', password: 'SurveyPass123' }
    });
    const current = await request('/auth/me', { token: login.body.token });
    assert.equal(current.status, 200);
    assert.equal(current.body.user.id, USER_ID);
    assert.equal(Object.prototype.hasOwnProperty.call(current.body.user, 'password'), false);
  });
});

test('updates profile name through an authenticated endpoint', async () => {
  await withApi(async ({ request }) => {
    await register(request);
    const login = await request('/auth/login', {
      method: 'POST',
      body: { email: 'person@example.com', password: 'SurveyPass123' }
    });
    const updated = await request('/users/profile', {
      method: 'PUT',
      token: login.body.token,
      body: { name: 'Updated Respondent' }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.user.name, 'Updated Respondent');
    assert.equal(updated.body.user.email, 'person@example.com');
    assert.equal(Object.prototype.hasOwnProperty.call(updated.body.user, 'password'), false);
    assert.equal((await request('/users/profile', { method: 'PUT', body: { name: 'No token' } })).status, 401);
  });
});

test('changes password, revokes old tokens, and requires a fresh login', async () => {
  await withApi(async ({ request, User }) => {
    await register(request);
    const login = await request('/auth/login', {
      method: 'POST',
      body: { email: 'person@example.com', password: 'SurveyPass123' }
    });
    const invalidOldPassword = await request('/users/change-password', {
      method: 'PUT',
      token: login.body.token,
      body: { oldPassword: 'incorrect', newPassword: 'DifferentPass456' }
    });
    assert.equal(invalidOldPassword.status, 401);

    const invalidNewPassword = await request('/users/change-password', {
      method: 'PUT',
      token: login.body.token,
      body: { oldPassword: 'SurveyPass123', newPassword: 'short' }
    });
    assert.equal(invalidNewPassword.status, 400);

    const changed = await request('/users/change-password', {
      method: 'PUT',
      token: login.body.token,
      body: { oldPassword: 'SurveyPass123', newPassword: 'DifferentPass456' }
    });
    assert.equal(changed.status, 200);
    assert.match(changed.body.message, /log in again/i);
    assert.equal(User.users[0].tokenVersion, 1);
    assert.equal(await bcrypt.compare('DifferentPass456', User.users[0].password), true);
    assert.equal((await request('/auth/me', { token: login.body.token })).status, 401);

    const oldLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: 'person@example.com', password: 'SurveyPass123' }
    });
    assert.equal(oldLogin.status, 401);
    const freshLogin = await request('/auth/login', {
      method: 'POST',
      body: { email: 'person@example.com', password: 'DifferentPass456' }
    });
    assert.equal(freshLogin.status, 200);
    assert.equal((await request('/auth/me', { token: freshLogin.body.token })).status, 200);
  });
});
