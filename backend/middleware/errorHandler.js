// Controllers simply throw. Express 5 passes the error here, so every failure
// is answered in one consistent way.
export const notFound = (req, res) => {
  res.status(404).json({ message: 'Not found' });
};

const describe = (error) => {
  if (error.name === 'AppError' || error.name === 'SlotUnavailableError') {
    return { status: error.status, message: error.message };
  }

  // Mongoose schema rules: the caller sent bad input.
  if (error.name === 'ValidationError' && error.errors) {
    const [first] = Object.values(error.errors);
    return {
      status: 400,
      message: first.name === 'CastError' ? `Invalid value for ${first.path}` : first.message,
    };
  }
  if (error.name === 'CastError') {
    return { status: 400, message: `Invalid value for ${error.path}` };
  }
  if (error.code === 11000) {
    return { status: 409, message: 'That already exists' };
  }

  if (error.type?.startsWith?.('Stripe')) {
    return { status: 502, message: 'The payment service did not respond. Please try again' };
  }

  // Unreadable JSON, body too large and similar.
  if (error.expose && error.status >= 400 && error.status < 500) {
    return { status: error.status, message: 'The request could not be read' };
  }

  // Anything else is our fault. Details go to the log, not to the caller.
  return { status: 500, message: 'Something went wrong. Please try again' };
};

// Express recognises an error handler by its four arguments.
export const errorHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);

  const { status, message } = describe(error);
  if (status >= 500) {
    console.error(`[${req.id}] ${req.method} ${req.path}`, error);
  }
  return res.status(status).json({ message, requestId: req.id });
};
