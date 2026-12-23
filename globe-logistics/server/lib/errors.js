'use strict';
class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

function errorHandler(err, req, res, _next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message;
  if (err.code === '23505') { status = 409; message = 'That record already exists.'; }
  if (status >= 500) {
    console.error(err);
    message = 'Something went wrong on our side. Please try again.';
  }
  res.status(status).json({ error: message, fields: err.fields });
}

module.exports = { HttpError, errorHandler };
