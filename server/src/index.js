// Server entry point: load env, connect MongoDB, then listen.
// The Express app itself lives in app.js so tests can import it directly.
require('dotenv').config();
// Render provides its public HTTPS URL at runtime.
if (process.env.NODE_ENV === 'production' && !process.env.CLIENT_URL && process.env.RENDER_EXTERNAL_URL) {
  process.env.CLIENT_URL = process.env.RENDER_EXTERNAL_URL;
}

const connectDB = require('./config/db');
const app = require('./app');
const { startScheduler } = require('./services/scheduler');

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on port ${PORT}`);
      startScheduler();
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    process.exit(1);
  });
