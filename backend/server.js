const express = require('express');
const connectDB = require('./config/db');
const User = require('./models/user');
const { createAuthRouter, createUserRouter } = require('./routes/auth');
const { createResponsesRouter } = require('./routes/responses');
const { createSurveysRouter } = require('./routes/surveys');
const createAuthenticateToken = require('./middleware/authenticate-token');
const closeExpiredSurveys = require('./services/survey-status');

function createApp(options) {
  const appOptions = options || {};
  const app = express();
  app.use(express.json());
  const authOptions = {
    ...appOptions,
    User: appOptions.User || User
  };
  const authenticate = appOptions.authMiddleware ||
    createAuthenticateToken({
      User: authOptions.User,
      jwtSecret: appOptions.jwtSecret,
      verifyOptions: appOptions.verifyOptions
    });

  app.use('/api/auth', createAuthRouter({ ...authOptions, authenticateToken: authenticate }));
  app.use('/api/users', createUserRouter({ ...authOptions, authenticateToken: authenticate }));
  app.use('/api', createResponsesRouter({ ...appOptions, authMiddleware: authenticate }));
  app.use('/api', createSurveysRouter({ ...appOptions, authMiddleware: authenticate }));
  app.use((error, req, res, next) => {
    console.error(error);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });
  return app;
}

async function startServer() {
  await connectDB();
  await closeExpiredSurveys();
  const closeTimer = setInterval(() => {
    closeExpiredSurveys().catch((error) => {
      console.error('Failed to close expired surveys: ' + error.message);
    });
  }, 60 * 1000);
  closeTimer.unref();
  const app = createApp();
  const port = Number(process.env.PORT) || 3001;
  app.listen(port, () => {
    console.log('Survey API listening on port ' + port + '.');
  });
}

if (require.main === module) {
  require('dotenv').config();
  startServer().catch((error) => {
    console.error('Server failed to start: ' + error.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp };
