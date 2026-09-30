/** An error that carries an HTTP status code and optional per-field messages. */
class HttpError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} message user friendly message
   * @param {object} [errors] map of field name -> message
   */
  constructor(status, message, errors) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

/** Express error-handling middleware: converts any error into a JSON response. */
function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message, errors: err.errors });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'That upload is too large. Images must be smaller than 2MB.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'The request body is not valid JSON.' });
  }
  console.error('Unhandled error:', err);
  return res.status(500).json({ message: 'Something went wrong on the server. Please try again.' });
}

module.exports = { HttpError, errorHandler };
