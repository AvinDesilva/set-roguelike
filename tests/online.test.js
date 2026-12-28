const test = require('node:test');
const assert = require('node:assert');
const { create } = require('../online.js');

// Stands in for the Amplify SDK client, which answers { data, error, status }.
function fake() {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const server = { calls: [], down: false, refuse: {}, signedIn: false };
  const reply = (name, args, data) => {
    if (server.down) return { data: null, error: { message: 'Failed to fetch' }, status: 0 };
    server.calls.push([name, args]);
    if (server.refuse[name]) return { data: null, ...server.refuse[name] };
    return { data, error: null, status: 200 };
  };
  const enter = async (args) => { server.signedIn = true; return reply('enter', args, { user: { id: 'u1' } }); };
  const client = {
    rpc: async (fn, args) => reply(fn, args, null),
    auth: {
      signUp: { email: enter }, signIn: { email: enter },
      signOut: async () => reply('signOut'),
      getSession: async () => reply('getSession', undefined, { session: server.signedIn ? {} : null }),
    },
  };
  return { server, storage, online: create(client, storage) };
}
const run = { floors: 8, mode: 'classic', secs: 90, score: 500, cleared: true };
const submitted = (server) => server.calls.filter(([name]) => name === 'terino_submit').map(([, args]) => args);

test('with no backend, accounts are off', () => {
  assert.equal(create(null, {}).ready, false);
});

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
  assert.equal(await online.submit(run), 'waiting');
  server.down = false;
  assert.equal(await online.flush(), 'sent');
  await online.flush();
  assert.deepEqual(submitted(server), [run]);
});

test('a run the server refuses is dropped, not retried forever', async () => {
  const { server, online } = fake();
  await online.signUp('rex', 'longenough');
  server.refuse.terino_submit = { status: 400, error: { message: 'bad score' } };
  assert.equal(await online.submit(run), 'rejected');
  await online.flush();
  assert.equal(submitted(server).length, 1);
});

test('wrong password reads plainly', async () => {
  const { server, online } = fake();
  server.refuse.enter = { error: { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' } };
  await assert.rejects(online.signIn('rex', 'longenough'), /Wrong username or password/);
  assert.equal(online.user(), null);
});

test('a session that ended signs the player out and keeps the run', async () => {
  const { server, online, storage } = fake();
  await online.signUp('rex', 'longenough');
  server.signedIn = false;
  server.refuse.terino_submit = { status: 401, error: { message: 'permission denied' } };
  assert.equal(await online.submit(run), 'signedout');
  assert.equal(online.user(), null);
  assert.equal(JSON.parse(storage.getItem('terino-pending')).length, 1);
});

test('another tab signing in changes who this one acts for', async () => {
  const { server, online, storage } = fake();
  await online.signUp('rex', 'longenough');
  server.down = true;
  await online.submit(run);
  server.down = false;
  storage.setItem('terino-user', JSON.stringify({ id: 'u2', name: 'fido' }));
  await online.flush();
  assert.equal(submitted(server).length, 0);
});

test('a sign-up cut off before the player row is made heals on the next request', async () => {
  const { server, online } = fake();
  server.refuse.terino_join = { status: 503, error: { message: 'down' } };
  await assert.rejects(online.signUp('rex', 'longenough'));
  delete server.refuse.terino_join;
  server.calls.length = 0;
  await online.friends();
  assert.deepEqual(server.calls.map(([name]) => name), ['terino_join', 'terino_friends']);
});
