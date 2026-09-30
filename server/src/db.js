/**
 * MongoDB access using the standard `mongodb` Node.js driver (Mongoose is NOT
 * used). Each concern lives in its own collection:
 *
 *   users, groups, memberships, bans, channels, messages,
 *   requests, notifications, logs, meta
 */
const COLLECTION_NAMES = [
  'users',
  'groups',
  'memberships',
  'bans',
  'channels',
  'messages',
  'requests',
  'notifications',
  'logs',
  'meta',
];

/**
 * Create indexes that enforce uniqueness and keep the common queries fast
 * (important for large groups / many messages).
 * @param {object} cols map of collection name -> collection
 */
async function ensureIndexes(cols) {
  await cols.users.createIndex({ email: 1 }, { unique: true });
  await cols.users.createIndex({ id: 1 }, { unique: true });
  await cols.groups.createIndex({ id: 1 }, { unique: true });
  await cols.groups.createIndex({ titleLower: 1 }, { unique: true });
  await cols.groups.createIndex({ memberCount: -1 });
  await cols.memberships.createIndex({ groupId: 1, email: 1 }, { unique: true });
  await cols.memberships.createIndex({ email: 1 });
  await cols.bans.createIndex({ groupId: 1, email: 1 }, { unique: true });
  await cols.channels.createIndex({ id: 1 }, { unique: true });
  await cols.channels.createIndex({ groupId: 1 });
  await cols.messages.createIndex({ channelId: 1, ts: -1 });
  await cols.requests.createIndex({ id: 1 }, { unique: true });
  await cols.requests.createIndex({ status: 1, type: 1 });
  await cols.requests.createIndex({ senderEmail: 1 });
  await cols.notifications.createIndex({ userEmail: 1, createdAt: -1 });
  await cols.logs.createIndex({ createdAt: -1 });
}

/**
 * Connect to MongoDB and return the collections used by the app.
 * @param {string} url MongoDB connection string
 * @param {string} dbName database name
 * @returns {Promise<{client: object, cols: object}>}
 */
async function connectDb(url, dbName) {
  const { MongoClient } = require('mongodb'); // required lazily so tests need no driver
  const client = new MongoClient(url);
  await client.connect();
  const db = client.db(dbName);
  const cols = {};
  for (const name of COLLECTION_NAMES) cols[name] = db.collection(name);
  await ensureIndexes(cols);
  return { client, cols };
}

/** Projection that hides Mongo's internal _id from API results. */
const NO_ID = { projection: { _id: 0 } };

module.exports = { connectDb, ensureIndexes, COLLECTION_NAMES, NO_ID };
