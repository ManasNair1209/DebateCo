/**
 * DebateCo - Global Error Handler Middleware
 */
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  const status = err.status || err.statusCode || 500;
  const isDev = process.env.NODE_ENV !== 'production';
  const expose = status < 500 || isDev; // never leak internals of server faults in production

  console.error(`[ERROR] ${req.method} ${req.originalUrl.split('?')[0]} -> ${status}: ${err.message}`);
  if (isDev && status >= 500) console.error(err.stack);

  res.status(status).json({
    error: err.code || (status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST'),
    message: expose ? (err.message || 'Request failed.') : 'An unexpected error occurred.',
  });
}

function notFound(req, res) {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl.split('?')[0]} not found.`,
  });
}

module.exports = { errorHandler, notFound };
