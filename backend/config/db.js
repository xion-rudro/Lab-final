const mongoose = require('mongoose');

async function connectDB() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;

  if (!uri) {
    throw new Error(
      'MongoDB URI is missing. Add MONGODB_URI to backend/.env (see .env.example).'
    );
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
    console.log('Connected to MongoDB.');
  } catch (error) {
    throw new Error('MongoDB connection failed: ' + error.message);
  }
}

module.exports = connectDB;
