import 'dotenv/config';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDB } from './config/db.js';
import { startWorker } from './utils/worker.js';

const PORT = Number(process.env.PORT) || 5000;

const start = async () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set in backend/.env');
  await connectDB();

  const server = createApp().listen(PORT, (error) => {
    if (error) {
      console.error(error.code === 'EADDRINUSE'
        ? `Port ${PORT} is already in use. Stop the other backend, or set PORT in backend/.env.`
        : error.message);
      process.exit(1);
    }
    console.log(`Server Started on http://localhost:${PORT}`);
  });
  const stopWorker = startWorker();

  // Finish what is in progress before the host shuts us down.
  const shutDown = () => {
    setTimeout(() => process.exit(1), 10_000).unref();
    server.close(async () => {
      await stopWorker();
      await mongoose.disconnect();
      process.exit(0);
    });
  };
  process.once('SIGTERM', shutDown);
  process.once('SIGINT', shutDown);
};

start().catch((error) => {
  console.error('Could not start the server:', error.message);
  process.exit(1);
});
