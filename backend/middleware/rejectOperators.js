import { AppError } from '../utils/errors.js';

// MongoDB treats keys such as "$ne" as commands. No request of ours needs one,
// so a body that contains any is refused before it reaches a controller.
const hasOperator = (value) => {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, child]) => key.startsWith('$') || hasOperator(child));
};

const rejectOperators = (req, res, next) => {
  if (hasOperator(req.body) || hasOperator(req.query)) {
    throw new AppError(400, 'Request contains characters that are not allowed');
  }
  next();
};

export default rejectOperators;
