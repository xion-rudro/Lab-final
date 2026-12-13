const jwt = require('jsonwebtoken');
const User = require('../models/user');

function createAuthenticateToken(options = {}) {
  const UserModel = options.User || User;
  const secret = options.jwtSecret || process.env.JWT_SECRET;
  const verifyOptions = options.verifyOptions || {};

  return async function authenticateToken(req, res, next) {
    const authorization = req.get('authorization') || '';
    const match = authorization.match(/^Bearer\s+(\S+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!secret) {
      return next(new Error('JWT_SECRET is not configured.'));
    }

    let payload;
    try {
      payload = jwt.verify(match[1], secret, verifyOptions);
    } catch (error) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      typeof payload.sub !== 'string' ||
      !Number.isInteger(payload.tokenVersion)
    ) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    try {
      const user = await UserModel.findById(payload.sub).select('+tokenVersion');
      if (!user || Number(user.tokenVersion || 0) !== payload.tokenVersion) {
        return res.status(401).json({ error: 'Invalid or expired authentication token.' });
      }
      req.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = createAuthenticateToken;
