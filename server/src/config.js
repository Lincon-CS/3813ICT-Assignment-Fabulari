/**
 * Central configuration. Every value can be overridden with an environment
 * variable so the same code runs locally, in tests and in deployment.
 */
module.exports = {
  PORT: Number(process.env.PORT) || 3000,
  MONGO_URL: process.env.MONGO_URL || 'mongodb://127.0.0.1:27017',
  DB_NAME: process.env.DB_NAME || 'fabulari',
  // Secret used to sign login tokens. MUST be overridden in production.
  JWT_SECRET: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  TOKEN_TTL_SECONDS: 60 * 60 * 24 * 7, // 7 days
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:4200',
  // One-time bootstrap credentials for the Super Admin account.
  SUPER_ADMIN_EMAIL: process.env.SUPER_ADMIN_EMAIL || 'admin@fabulari.com',
  SUPER_ADMIN_PASSWORD: process.env.SUPER_ADMIN_PASSWORD || 'SuperAdmin1',
  // Business rules (see Phase2.md section 1).
  MAX_IMAGE_BYTES: 2 * 1024 * 1024, // 2MB per image / avatar
  MESSAGE_RETENTION: 5, // only the last N messages per channel are kept
  BCRYPT_ROUNDS: 10,
};
