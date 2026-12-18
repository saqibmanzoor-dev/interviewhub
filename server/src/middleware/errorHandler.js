export function errorHandler(err, _req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  console.error('[Error Handler]', err);

  let statusCode = err.statusCode || (res.statusCode >= 400 ? res.statusCode : 500);
  let message = err.message || 'Internal Server Error';

  if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid resource identifier.';
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors || {})
      .map((e) => e.message)
      .join(', ') || 'Validation failed.';
  } else if (err.code === 11000) {
    statusCode = 409;
    message = 'A record with that unique value already exists.';
  } else if (err.message === 'Origin not allowed by CORS') {
    statusCode = 403;
  }

  const isProd = process.env.NODE_ENV === 'production';
  const safeMessage = statusCode >= 500 && isProd ? 'Internal Server Error' : message;

  return res.status(statusCode).json({
    success: false,
    message: safeMessage,
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });
}
