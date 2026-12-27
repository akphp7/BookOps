import mongoose from 'mongoose';
import { AppError } from './errors.js';
import { isValidDate, isValidTime } from './time.js';

// Each helper returns a clean value or throws a 400. Checking that the value is
// really a string is what stops objects such as {"$ne": null} reaching a query.

export const requireText = (value, label, { max = 200 } = {}) => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(400, `${label} is required`);
  }
  const text = value.trim();
  if (text.length > max) {
    throw new AppError(400, `${label} is too long (maximum ${max} characters)`);
  }
  return text;
};

export const optionalText = (value, label, { max = 1000 } = {}) => {
  if (value === undefined || value === null || value === '') return '';
  return requireText(value, label, { max });
};

export const requireEmail = (value, label = 'Email') => {
  const email = requireText(value, label, { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(400, `${label} is not a valid email address`);
  }
  return email;
};

// bcrypt only uses the first 72 bytes, so longer passwords would be cut silently.
export const requireNewPassword = (value) => {
  if (typeof value !== 'string' || value.length < 8) {
    throw new AppError(400, 'Password must be at least 8 characters');
  }
  if (Buffer.byteLength(value) > 72) {
    throw new AppError(400, 'Password is too long');
  }
  return value;
};

export const requireDate = (value, label = 'Date') => {
  if (!isValidDate(value)) throw new AppError(400, `${label} must be a real date (YYYY-MM-DD)`);
  return value;
};

export const requireTime = (value, label = 'Time') => {
  if (!isValidTime(value)) throw new AppError(400, `${label} must be a time (HH:mm)`);
  return value;
};

export const requireId = (value, label = 'Id') => {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value)) {
    throw new AppError(400, `${label} is not valid`);
  }
  return value;
};
