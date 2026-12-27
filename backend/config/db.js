import mongoose from 'mongoose';

export const connectDB = async () => {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');
  await mongoose.connect(process.env.MONGO_URI);
  console.log('DB Connected');

  // Create collections and indexes before taking requests.
  const results = await Promise.allSettled(Object.values(mongoose.models).map((model) => model.init()));
  results
    .filter((result) => result.status === 'rejected')
    .forEach((result) => console.error('Could not build an index:', result.reason.message));
};
