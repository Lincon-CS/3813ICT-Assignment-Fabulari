/**
 * A small in-memory stand-in for the MongoDB collections used by the app.
 * It implements just the driver methods/operators Fabulari uses, so the
 * backend test-suite runs without a MongoDB server. The production code path
 * (src/db.js) uses the real `mongodb` driver.
 */
const { COLLECTION_NAMES } = require('../../src/db');

let idCounter = 0;

/** Read a possibly-dotted path from an object. */
const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/** Compare two values (Dates by time value). */
const norm = (x) => (x instanceof Date ? x.getTime() : x);

/** Does one field value satisfy a query condition (equality or operator object)? */
function matchesCondition(value, cond) {
  const isOps = cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond) && Object.keys(cond).some((k) => k.startsWith('$'));
  if (!isOps) {
    if (Array.isArray(value) && !Array.isArray(cond)) return value.some((v) => norm(v) === norm(cond));
    return norm(value) === norm(cond);
  }
  return Object.entries(cond).every(([op, arg]) => {
    switch (op) {
      case '$in': return arg.some((a) => (Array.isArray(value) ? value.includes(a) : norm(value) === norm(a)));
      case '$nin': return !arg.some((a) => (Array.isArray(value) ? value.includes(a) : norm(value) === norm(a)));
      case '$ne': return norm(value) !== norm(arg);
      case '$lte': return norm(value) <= norm(arg);
      case '$lt': return norm(value) < norm(arg);
      case '$gte': return norm(value) >= norm(arg);
      case '$gt': return norm(value) > norm(arg);
      case '$exists': return (value !== undefined) === arg;
      case '$regex': return new RegExp(arg, cond.$options || '').test(value ?? '');
      case '$options': return true;
      default: throw new Error(`fakeDb: unsupported operator ${op}`);
    }
  });
}

/** Does a document match a whole filter object? */
function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === '$or') return cond.some((f) => matches(doc, f));
    if (key === '$and') return cond.every((f) => matches(doc, f));
    return matchesCondition(getPath(doc, key), cond);
  });
}

/** Apply a projection that excludes fields (e.g. { _id: 0, passwordHash: 0 }). */
function project(doc, projection) {
  if (!projection) return doc;
  const out = { ...doc };
  for (const [k, on] of Object.entries(projection)) if (on === 0) delete out[k];
  return out;
}

class Cursor {
  constructor(docs, projection) {
    this.docs = docs;
    this.projection = projection;
  }
  sort(spec) {
    const entries = Object.entries(spec);
    this.docs.sort((a, b) => {
      for (const [k, dir] of entries) {
        const x = norm(getPath(a, k));
        const y = norm(getPath(b, k));
        if (x < y) return -1 * dir;
        if (x > y) return 1 * dir;
      }
      return 0;
    });
    return this;
  }
  skip(n) { this.docs = this.docs.slice(n); return this; }
  limit(n) { this.docs = this.docs.slice(0, n); return this; }
  async toArray() { return this.docs.map((d) => structuredClone(project(d, this.projection))); }
}

class FakeCollection {
  constructor() {
    this.docs = [];
    this.uniques = [];
  }
  async createIndex(spec, opts = {}) { if (opts.unique) this.uniques.push(Object.keys(spec)); return 'idx'; }
  checkUnique(doc, ignore) {
    for (const keys of this.uniques) {
      const clash = this.docs.some((d) => d !== ignore && keys.every((k) => norm(getPath(d, k)) === norm(getPath(doc, k))));
      if (clash) throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    }
  }
  async insertOne(doc) {
    doc._id = doc._id || `oid${++idCounter}`;
    this.checkUnique(doc);
    this.docs.push(structuredClone(doc));
    return { acknowledged: true, insertedId: doc._id };
  }
  find(filter = {}, opts = {}) { return new Cursor(this.docs.filter((d) => matches(d, filter)), opts.projection); }
  async findOne(filter = {}, opts = {}) { const r = await this.find(filter, opts).limit(1).toArray(); return r[0] || null; }
  async countDocuments(filter = {}) { return this.docs.filter((d) => matches(d, filter)).length; }
  applyUpdate(doc, update) {
    const next = structuredClone(doc);
    for (const [k, v] of Object.entries(update.$set || {})) next[k] = v;
    for (const k of Object.keys(update.$unset || {})) delete next[k];
    for (const [k, v] of Object.entries(update.$inc || {})) next[k] = (next[k] || 0) + v;
    for (const [k, v] of Object.entries(update.$push || {})) next[k] = [...(next[k] || []), v];
    for (const [k, v] of Object.entries(update.$pull || {})) next[k] = (next[k] || []).filter((x) => x !== v);
    this.checkUnique(next, doc);
    Object.keys(doc).forEach((k) => delete doc[k]);
    Object.assign(doc, next);
  }
  async updateOne(filter, update) {
    const doc = this.docs.find((d) => matches(d, filter));
    if (!doc) return { matchedCount: 0, modifiedCount: 0 };
    this.applyUpdate(doc, update);
    return { matchedCount: 1, modifiedCount: 1 };
  }
  async updateMany(filter, update) {
    const hits = this.docs.filter((d) => matches(d, filter));
    hits.forEach((d) => this.applyUpdate(d, update));
    return { matchedCount: hits.length, modifiedCount: hits.length };
  }
  async deleteOne(filter) {
    const i = this.docs.findIndex((d) => matches(d, filter));
    if (i === -1) return { deletedCount: 0 };
    this.docs.splice(i, 1);
    return { deletedCount: 1 };
  }
  async deleteMany(filter = {}) {
    const before = this.docs.length;
    this.docs = this.docs.filter((d) => !matches(d, filter));
    return { deletedCount: before - this.docs.length };
  }
}

/** Create a fresh set of empty fake collections (with the real unique indexes). */
async function createFakeCols() {
  const cols = {};
  for (const name of COLLECTION_NAMES) cols[name] = new FakeCollection();
  await require('../../src/db').ensureIndexes(cols);
  return cols;
}

module.exports = { createFakeCols };
