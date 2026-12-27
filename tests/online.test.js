const test = require('node:test');
const assert = require('node:assert');
const { create } = require('../online.js');

function fake() {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const server = { calls: [], down: false, refuse: null };
  const fetcher = async (url, { body }) => {
    const path = url.replace('http://x', '');
    if (server.down) throw new Error('no signal');
    server.calls.push([path, JSON.parse(body)]);
    if (server.refuse && path.endsWith(server.refuse.path)) return { ok: false, status: server.refuse.status, text: async () => JSON.stringify(server.refuse.body) };
    const session = { user: { id: 'u1' }, access_token: 'a', refresh_token: 'r', expires_in: 3600 };
    return { ok: true, status: 200, text: async () => (path.startsWith('/auth') ? JSON.stringify(session) : '') };
  };
  return { server, storage, online: create({ url: 'http://x', key: 'k' }, fetcher, storage) };
}
const run = { floors: 8, mode: 'classic', secs: 90, score: 500, cleared: true };
const submitted = (server) => server.calls.filter(([p]) => p.endsWith('terino_submit'));

test('sign up uses a made-up address and lowercases the name', async () => {
  const { server, online } = fake();
  await online.signUp(' Rex ', 'longenough');
  assert.equal(server.calls[0][1].email, 'rex@players.set-roguelike.amplify.app');
  assert.deepEqual(online.user(), { id: 'u1', name: 'rex' });
});

test('bad names and short passwords never leave the phone', async () => {
  const { server, online } = fake();
  await assert.rejects(online.signUp('a b', 'longenough'));
  await assert.rejects(online.signUp('rex', 'short'));
  assert.equal(server.calls.length, 0);
});

test('a run finished offline is sent once the signal is back', async () => {
  const { server, online } = fake();
  await online.signUp('rex', 'longenough');
  server.down = true;
  assert.equal(await online.submit(run), false);
  server.down = false;
  assert.equal(await online.flush(), true);
  await online.flush();
  assert.deepEqual(submitted(server).map(([, b]) => b), [run]);
});

test('a run the server refuses is dropped, not retried forever', async () => {
  const { server, online } = fake();
  await online.signUp('rex', 'longenough');
  server.refuse = { path: 'terino_submit', status: 400, body: { message: 'bad score' } };
  await online.submit(run);
  await online.flush();
  assert.equal(submitted(server).length, 1);
});

test('wrong password reads plainly', async () => {
  const { server, online } = fake();
  server.refuse = { path: 'grant_type=password', status: 400, body: { error_code: 'invalid_credentials' } };
  await assert.rejects(online.signIn('rex', 'longenough'), /Wrong username or password/);
  assert.equal(online.user(), null);
});
