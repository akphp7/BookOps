import User from '../models/User.js';
import { isDemo } from '../utils/demo.js';
import { AppError } from '../utils/errors.js';

// For actions that reach the outside world. Use after `auth`.
const notInDemo = async (req, res, next) => {
  const user = await User.findById(req.user.id).select('demoExpiresAt').lean();
  if (isDemo(user)) throw new AppError(403, 'This is switched off in the demo');
  next();
};

export default notInDemo;
