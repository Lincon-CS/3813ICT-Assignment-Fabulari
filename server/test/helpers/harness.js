const { createFakeCols } = require('./fakeDb');
const { createApp } = require('../../src/app');
const { bootstrapSuperAdmin } = require('../../src/bootstrap');
const baseConfig = require('../../src/config');

/** A realtime double that records every event instead of sending it. */
function createRecorder() {
  const events = [];
  return {
    events,
    emitToUser: (email, event, payload) => events.push({ to: `user:${email}`, event, payload }),
    emitToGroup: (id, event, payload) => events.push({ to: `group:${id}`, event, payload }),
    emitToChannel: (id, event, payload) => events.push({ to: `channel:${id}`, event, payload }),
    kickUser: async (email, groupId, channelIds) => events.push({ to: `user:${email}`, event: 'kick', payload: { groupId, channelIds } }),
    disconnectUser: (email) => events.push({ to: `user:${email}`, event: 'disconnect', payload: {} }),
  };
}

/**
 * Start the real Express app on a random port, backed by the in-memory DB.
 * @returns {Promise<{api: Function, ctx: object, close: Function, register: Function, login: Function}>}
 */
async function startTestApp() {
  const cols = await createFakeCols();
  const config = { ...baseConfig, BCRYPT_ROUNDS: 4, JWT_SECRET: 'test-secret' };
  const realtime = createRecorder();
  const ctx = { cols, config, realtime };
  await bootstrapSuperAdmin(ctx);
  const app = createApp(ctx);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  /** Call the API. Returns { status, body }. */
  async function api(method, path, { token, body } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.text(), headers: res.headers };
  }

  let counter = 0;
  /** Register a new user and return { token, user }. */
  async function register(overrides = {}) {
    counter += 1;
    const body = { email: `user${counter}@test.com`, firstName: 'Test', lastName: `User${counter}`, age: 25, password: 'Password1', ...overrides };
    const res = await api('POST', '/api/auth/register', { body });
    if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
    return res.body;
  }
  /** Log the bootstrapped Super Admin in. */
  async function loginSuperAdmin() {
    const res = await api('POST', '/api/auth/login', { body: { email: config.SUPER_ADMIN_EMAIL, password: config.SUPER_ADMIN_PASSWORD } });
    return res.body;
  }
  /**
   * Create a group as `owner` via the real request flow: owner applies,
   * Super Admin approves. Returns the created group.
   */
  async function makeGroup(owner, sa, { title = 'Test Group', ageLimit = 0 } = {}) {
    const r = await api('POST', '/api/requests/group-create', { token: owner.token, body: { title, description: 'A test community.', ageLimit } });
    const ok = await api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: sa.token, body: { decision: 'approved' } });
    if (ok.status !== 200) throw new Error(`approve failed: ${JSON.stringify(ok.body)}`);
    const list = await api('GET', '/api/groups?scope=mine', { token: owner.token });
    return list.body.items.find((g) => g.title === title);
  }
  /** Have `user` request to join `group` and `admin` approve it. */
  async function joinGroup(user, admin, group) {
    const r = await api('POST', `/api/groups/${group.id}/join`, { token: user.token, body: {} });
    if (r.status !== 201) throw new Error(`join failed: ${JSON.stringify(r.body)}`);
    return api('POST', `/api/requests/${r.body.request.id}/resolve`, { token: admin.token, body: { decision: 'approved' } });
  }

  return {
    api, base, ctx, register, loginSuperAdmin, makeGroup, joinGroup, realtime,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { startTestApp, createRecorder };
