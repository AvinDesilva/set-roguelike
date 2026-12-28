const test = require('node:test');
const assert = require('node:assert');
const Rooms = require('../rooms.js');

const fresh = () => ({ hearts: 4, total: 0, wallet: 0, upgrades: {}, floor: 1, path: [], done: false, hist: [] });
const row = (seat, state, more) => ({ seat, name: 'P' + seat, gone: false, hexed: false, idle: 0, state, ...more });

test('only well-formed invite codes are followed', () => {
  assert.equal(Rooms.codeFrom('?join=0123456789ab'), '0123456789ab');
  assert.equal(Rooms.codeFrom('?join=<script>'), null);
  assert.equal(Rooms.codeFrom(''), null);
});

test('what another phone reports is cut back to plain values', () => {
  const s = Rooms.clean({ total: '<img>', hearts: -3, floor: 99, upgrades: { '"><b>': 2, 'color-red': 9 }, path: ['clear', '<i>'] });
  assert.deepEqual([s.total, s.hearts, s.floor, s.upgrades, s.path], [0, 0, 16, { 'color-red': 3 }, ['clear', undefined]]);
  assert.equal(Rooms.cleanSetup({ floors: '<b>', secs: 5, bosses: ['x'] }).floors, 12);
});

test('merging keeps this phone’s own player and takes the rest from the server', () => {
  const mine = { ...fresh(), seat: 0, name: 'A', total: 90 };
  const out = Rooms.merge([mine], [row(0, { total: 10 }), row(1, { total: 40, hearts: 2 })], 0, fresh);
  assert.equal(out[0], mine);
  assert.equal(out[0].total, 90);
  assert.equal(out[1].total, 40);
  assert.equal(Rooms.merge(out, [row(0), row(1, { hearts: 4 }, { gone: true })], 0, fresh)[1].hearts, 0);
});

test('rivals are compared after the same number of turns', () => {
  const me = { ...fresh(), total: 30, hist: [30] };
  const ahead = { ...fresh(), total: 200, hist: [50, 120, 200] };
  assert.equal(Rooms.sameTurns([me, ahead], 0)[1].total, 50);
});

test('a game ends when nobody is climbing or one is left standing', () => {
  const p = (more) => ({ ...fresh(), ...more });
  assert.equal(Rooms.isOver([p({ done: true }), p({})]), false);
  assert.equal(Rooms.isOver([p({ done: true }), p({ done: true })]), true);
  assert.equal(Rooms.isOver([p({}), p({ hearts: 0 })]), true);
  assert.equal(Rooms.isOver([p({}), p({ gone: true })]), true);
});

test('calls go to the database as a visitor, and refusals read plainly', async () => {
  let sent;
  const rooms = Rooms.create({ url: 'https://x.test/', key: 'public' }, async (url, init) => {
    sent = { url, init };
    return { ok: false, status: 400, text: async () => '{"message":"That game is full."}' };
  });
  await assert.rejects(rooms.join('0123456789ab', 'Bo'), { message: 'That game is full.', offline: false });
  assert.equal(sent.url, 'https://x.test/rest/rpc/terino_room_join');
  assert.equal(sent.init.headers.apikey, 'public');
  assert.equal(Rooms.create().ready, false);
});

test('a lone survivor wins only after playing as long as those who fell', () => {
  const fell = { ...fresh(), hearts: 0, hist: [10, 20, 30, 30] };
  assert.equal(Rooms.isOver([fell, fresh()]), false);
  assert.equal(Rooms.isOver([fell, { ...fresh(), hist: [0, 0, 0, 0] }]), true);
});
