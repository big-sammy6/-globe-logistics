'use strict';
const { HttpError } = require('./errors');
const { COUNTRY_CODES } = require('./constants');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Each rule returns [value, errorMessage]
const str = ({ max = 200, min = 1, optional = false } = {}) => (v) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return optional ? [''] : [s, 'is required'];
  if (s.length < min) return [s, `must be at least ${min} characters`];
  return s.length > max ? [s, `must be at most ${max} characters`] : [s];
};
const email = (v) => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return EMAIL.test(s) && s.length <= 200 ? [s] : [s, 'must be a valid email address'];
};
const phone = ({ optional = false } = {}) => (v) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s && optional) return [''];
  return /^\+?[0-9 ()-]{7,20}$/.test(s) ? [s] : [s, 'must be a valid phone number'];
};
const num = ({ min = 0, max = 1e9, int = false } = {}) => (v) => {
  const n = v === '' || v === null || v === undefined || typeof v === 'boolean' ? NaN : Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) {
    return [n, `must be ${int ? 'a whole number' : 'a number'} from ${min} to ${max}`];
  }
  return [n];
};
const oneOf = (list) => (v) => (list.includes(v) ? [v] : [v, `must be one of: ${list.join(', ')}`]);
const country = ({ optional = false } = {}) => (v) => {
  if (!v && optional) return [''];
  return COUNTRY_CODES.includes(v) ? [v] : [v, 'must be a country from the list'];
};
const password = (v) => (typeof v === 'string' && v.length >= 10 && v.length <= 128 && /[a-z]/i.test(v) && /\d/.test(v)
  ? [v] : [v, 'must be 10 to 128 characters with at least one letter and one number']);

/** Validates body against a schema; unknown keys are dropped. */
function validate(body, schema) {
  const out = {};
  const fields = {};
  for (const [key, rule] of Object.entries(schema)) {
    const [value, error] = rule(body?.[key]);
    if (error) fields[key] = error;
    out[key] = value;
  }
  const bad = Object.keys(fields);
  if (bad.length) throw new HttpError(422, `Please check: ${bad.map((k) => `${k.replace(/_/g, ' ')} ${fields[k]}`).join('; ')}.`, fields);
  return out;
}

const idParam = (value) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new HttpError(404, 'Not found.');
  return n;
};

module.exports = { validate, str, email, phone, num, oneOf, country, password, idParam };
