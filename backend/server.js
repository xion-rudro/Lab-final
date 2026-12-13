const express = require('express');
const connectDB = require('./config/db');
const { createResponsesRouter } = require('./routes/responses');

function createApp(options) {
  const app = express();
  app.use(express.json());
  if (options && options.authMiddleware) {
    app.use(options.authMiddleware);
  }
  app.use('/api', createResponsesRouter(options));
  app.use((error, req, res, next) => {
    console.error(error);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });
  return app;
}

async function startServer() {
  await connectDB();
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
