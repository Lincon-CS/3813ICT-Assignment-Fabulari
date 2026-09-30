/**
 * Server-side validation. Each validator returns an error message string, or
 * null when the value is valid. `collect` groups them into an errors object so
 * the client can show a message beside the right form field.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Specification: minimum 8 characters and at least one uppercase letter (any characters allowed;
// 72 is bcrypt's input limit).
const PASSWORD_RE = /^(?=.*[A-Z]).{8,72}$/;
const ACCENTS = ['sky', 'sun', 'coral', 'navy'];
const AGE_LIMITS = [0, 13, 16, 18, 21];
const MIN_USER_AGE = 13;

/** Validate an email address. */
function emailError(email) {
  if (typeof email !== 'string' || !email.trim()) return 'Email is required.';
  if (email.length > 254 || !EMAIL_RE.test(email.trim())) return 'Enter a valid email address.';
  return null;
}

/** Validate a first or last name. */
function nameError(value, label) {
  if (typeof value !== 'string' || !value.trim()) return `${label} is required.`;
  if (value.trim().length > 40) return `${label} must be 40 characters or fewer.`;
  return null;
}

/** Validate an age (whole number, at least MIN_USER_AGE). */
function ageError(age) {
  if (age === null || age === undefined || age === '') return 'Age is required.';
  const n = Number(age);
  if (!Number.isInteger(n)) return 'Age must be a whole number.';
  if (n < MIN_USER_AGE) return `You must be at least ${MIN_USER_AGE} to join Fabulari.`;
  if (n > 120) return 'Enter a valid age.';
  return null;
}

/** Validate password complexity. */
function passwordError(password) {
  if (typeof password !== 'string' || !password) return 'Password is required.';
  if (!PASSWORD_RE.test(password)) {
    return 'Password must be 8 to 72 characters and include at least 1 uppercase letter.';
  }
  return null;
}

/** Validate a group title (max 30 characters). */
function groupTitleError(title) {
  if (typeof title !== 'string' || !title.trim()) return 'Group title is required.';
  if (title.trim().length > 30) return 'Group title must be 30 characters or fewer.';
  return null;
}

/** Validate a group description (max 250 characters). */
function groupDescriptionError(desc) {
  if (typeof desc !== 'string' || !desc.trim()) return 'Description is required.';
  if (desc.trim().length > 250) return 'Description must be 250 characters or fewer.';
  return null;
}

/** Validate the minimum age gate of a group. */
function ageLimitError(limit) {
  if (!AGE_LIMITS.includes(Number(limit))) return 'Choose a valid age limit (All ages, 13+, 16+, 18+ or 21+).';
  return null;
}

/** Validate the badge accent colour of a group. */
function accentError(accent) {
  if (!ACCENTS.includes(accent)) return 'Choose a valid badge accent.';
  return null;
}

/** Normalise a channel name to a lowercase-hyphen slug ("General Chat" -> "general-chat"). */
function normalizeChannelName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/^#/, '');
}

/** Validate a (normalised) channel name. */
function channelNameError(name) {
  if (!/^[a-z0-9][a-z0-9-]{0,29}$/.test(name)) {
    return 'Room names use letters, numbers and hyphens, up to 30 characters.';
  }
  return null;
}

/** Validate free-text reasons attached to requests / bans. */
function reasonError(text, { min = 5, max = 250, label = 'Reason' } = {}) {
  if (typeof text !== 'string' || text.trim().length < min) return `${label} must be at least ${min} characters.`;
  if (text.trim().length > max) return `${label} must be ${max} characters or fewer.`;
  return null;
}

/**
 * Run a map of { field: errorOrNull } and return only the failures.
 * @returns {object|null} errors keyed by field, or null when everything is valid
 */
function collect(checks) {
  const errors = {};
  for (const [field, message] of Object.entries(checks)) {
    if (message) errors[field] = message;
  }
  return Object.keys(errors).length ? errors : null;
}

module.exports = {
  ACCENTS,
  AGE_LIMITS,
  MIN_USER_AGE,
  emailError,
  nameError,
  ageError,
  passwordError,
  groupTitleError,
  groupDescriptionError,
  ageLimitError,
  accentError,
  normalizeChannelName,
  channelNameError,
  reasonError,
  collect,
};
