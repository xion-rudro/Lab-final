const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const User = require('../models/user');
const createAuthenticateToken = require('../middleware/authenticate-token');

const BCRYPT_ROUNDS = 10;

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

function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role
  };
}

function validatePassword(password, label) {
  if (typeof password !== 'string' || password.length < 8 || !/\d/.test(password)) {
    throw new ApiError(400, label + ' must be at least 8 characters and contain a number.');
  }
}

function createAuthRouter(options = {}) {
  const UserModel = options.User || User;
  const secret = options.jwtSecret || process.env.JWT_SECRET;
  const authenticate = options.authenticateToken ||
    createAuthenticateToken({ User: UserModel, jwtSecret: secret, verifyOptions: options.verifyOptions });
  const router = express.Router();

  function signToken(user) {
    if (!secret) throw new Error('JWT_SECRET is not configured.');
    return jwt.sign(
      { tokenVersion: Number(user.tokenVersion || 0) },
      secret,
      { subject: String(user._id), expiresIn: '30m' }
    );
  }

  router.post('/register', asyncRoute(async (req, res) => {
    const { name, email, password } = req.body || {};
    if (
      typeof name !== 'string' || !name.trim() ||
      typeof email !== 'string' || !email.trim() ||
      typeof password !== 'string' || !password
    ) {
      throw new ApiError(400, 'Name, email, and password are required.');
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new ApiError(400, 'Enter a valid email address.');
    }
    validatePassword(password, 'Password');

    const existing = await UserModel.findOne({ email: normalizedEmail }).select('_id');
    if (existing) throw new ApiError(409, 'An account with this email already exists.');

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    let user;
    try {
      user = await UserModel.create({
        name: name.trim(),
        email: normalizedEmail,
        password: passwordHash,
        role: 'user'
      });
    } catch (error) {
      if (error && error.code === 11000) {
        throw new ApiError(409, 'An account with this email already exists.');
      }
      throw error;
    }
    res.status(201).json({ user: publicUser(user) });
  }));

  router.post('/login', asyncRoute(async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      throw new ApiError(400, 'Email and password are required.');
    }
    const user = await UserModel.findOne({ email: email.trim().toLowerCase() })
      .select('+tokenVersion');
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new ApiError(401, 'Invalid email or password.');
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  }));

  router.get('/me', authenticate, asyncRoute(async (req, res) => {
    res.json({ user: publicUser(req.user) });
  }));

  router.use((error, req, res, next) => {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: error.message });
    }
    next(error);
  });

  return router;
}

function createUserRouter(options = {}) {
  const authenticate = options.authenticateToken ||
    createAuthenticateToken({
      User: options.User || User,
      jwtSecret: options.jwtSecret,
      verifyOptions: options.verifyOptions
    });
  const router = express.Router();

  router.put('/profile', authenticate, asyncRoute(async (req, res) => {
    const { name } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      throw new ApiError(400, 'Name is required.');
    }
    req.user.name = name.trim();
    await req.user.save();
    res.json({ user: publicUser(req.user) });
  }));

  router.put('/change-password', authenticate, asyncRoute(async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    if (typeof oldPassword !== 'string' || !oldPassword || typeof newPassword !== 'string') {
      throw new ApiError(400, 'Old password and new password are required.');
    }
    validatePassword(newPassword, 'New password');
    if (!(await bcrypt.compare(oldPassword, req.user.password))) {
      throw new ApiError(401, 'Old password is incorrect.');
    }
    if (oldPassword === newPassword) {
      throw new ApiError(400, 'New password must be different from the old password.');
    }
    req.user.password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    req.user.tokenVersion = Number(req.user.tokenVersion || 0) + 1;
    await req.user.save();
    res.json({ message: 'Password changed. Please log in again.' });
  }));

  router.use((error, req, res, next) => {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: error.message });
    }
    next(error);
  });

  return router;
}

module.exports = { createAuthRouter, createUserRouter, ApiError, publicUser, validatePassword };
