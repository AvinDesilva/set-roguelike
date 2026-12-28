// Group games on separate phones: the calls to the backend, and how one phone's view of
// the others is put together. No screens here, so it runs in Node tests too.
(function (root) {
  'use strict';

  const OFFLINE = 'Can’t reach the server. Check your connection.';

  // Calls the database's functions as a visitor, with the public key alone. The SDK would
  // ask the sign-in service for a session before every call, and a game polls constantly.
  function create({ url, key } = {}, post = (...args) => fetch(...args)) {
    async function call(fn, args) {
      let res, body;
      try {
        res = await post(`${url.replace(/\/$/, '')}/rest/rpc/terino_room_${fn}`, {
          method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify(args),
        });
        body = await res.text();
        body = body ? JSON.parse(body) : null;
      } catch (e) { throw Object.assign(new Error(OFFLINE), { offline: true }); }
      if (res.ok) return body;
      const offline = res.status >= 500 || res.status === 429;
      throw Object.assign(new Error(offline ? OFFLINE : body?.message || 'The server said no. Try again.'), { offline });
    }
    const seat = ({ code, token }) => ({ code, token });
    return {
      ready: !!(url && key),
      create: (name, setup) => call('new', { name, setup }),
      join: (code, name) => call('join', { code, name }),
      sync: (room, state = null, took = null) => call('sync', { ...seat(room), state, took }),
      start: (room) => call('start', seat(room)),
      trick: (room, target, trick) => call('trick', { ...seat(room), target, trick }),
      leave: (room) => call('leave', seat(room)),
      drop: (room, target) => call('drop', { ...seat(room), target }),
    };
  }

  const CODE = /^[0-9a-f]{12}$/;
  // The code in an invite link, or null.
  const codeFrom = (search) => {
    const code = new URLSearchParams(search).get('join');
    return code && CODE.test(code) ? code : null;
  };
  const linkFor = (page, code) => `${page}?join=${code}`;

  // What a phone reports about its own player.
  const stateOf = ({ hearts, total, wallet, upgrades, floor, path, done, hist }) =>
    ({ hearts, total, wallet, upgrades, floor, path, done, hist });

  // Other phones are not trusted: whatever they report is cut back to plain numbers and
  // known words before it reaches a screen.
  const int = (v, max = 1e6) => (Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0);
  const list = (v) => (Array.isArray(v) ? v.slice(0, 16) : []);
  function clean(state) {
    if (!state) return {};
    const upgrades = {};
    for (const [id, level] of Object.entries(state.upgrades || {}))
      if (/^[a-z-]{1,20}$/.test(id) && int(level, 3)) upgrades[id] = int(level, 3);
    return {
      hearts: int(state.hearts, 4), total: int(state.total), wallet: int(state.wallet), upgrades,
      floor: Math.max(1, int(state.floor, 16)),
      path: Array.from(list(state.path), (p) => (['clear', 'miss', 'skip'].includes(p) ? p : undefined)),
      done: state.done === true, hist: list(state.hist).map((n) => int(n)),
    };
  }

  function cleanSetup(setup) {
    const pick = (v, allowed) => (allowed.includes(v) ? v : allowed[1]);
    const floors = pick(setup?.floors, [8, 12, 16]);
    const bosses = list(setup?.bosses).filter((b) => ['dark', 'zoom', 'fuse', 'jam', 'fetch'].includes(b));
    while (bosses.length < 4) bosses.push('dark');
    return { mode: pick(setup?.mode, ['strict', 'classic']), secs: pick(setup?.secs, [30, 90, 60]),
      floors, speed: setup?.speed === 1 ? 1 : 0, bosses };
  }

  // Brings the list of players up to date with what the server says. This phone's own
  // player is the one it keeps itself; the server only knows what it was last told.
  function merge(players, rows, mySeat, fresh) {
    return rows.map((row) => {
      const known = players.find((p) => p.seat === row.seat);
      // Kept as the same object, as a turn in progress holds on to it.
      if (row.seat === mySeat && known) return Object.assign(known, { name: row.name, gone: row.gone });
      const p = { ...fresh(), ...known, ...clean(row.state),
        seat: row.seat, name: String(row.name), gone: row.gone, idle: row.idle, hex: row.hexed || undefined };
      if (p.gone) p.hearts = 0;
      return p;
    });
  }

  // Players climb at their own pace, so catching up is judged turn for turn: each rival
  // counts as they stood after as many turns as both have played.
  function sameTurns(players, i) {
    const mine = players[i].hist.length;
    return players.map((p, j) => {
      if (j === i) return p;
      const n = Math.min(mine, p.hist.length);
      return { ...p, total: n ? p.hist[n - 1] : 0, hearts: p.gone ? 0 : p.hearts };
    });
  }

  const climbing = (p) => !p.gone && p.hearts > 0 && !p.done;
  // Over once nobody is still climbing, or one player is left standing and has taken as many
  // turns as anyone who fell. Without that, a phone that never played would outlast them all.
  function isOver(players) {
    if (!players.some(climbing)) return true;
    const standing = players.filter((p) => !p.gone && p.hearts > 0);
    const fallen = players.filter((p) => !p.gone && p.hearts <= 0);
    return standing.length <= 1 && fallen.every((p) => standing[0].hist.length >= p.hist.length);
  }

  const api = { create, codeFrom, linkFor, stateOf, clean, cleanSetup, merge, sameTurns, climbing, isOver };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Rooms = { ...api, ...create(root.TERINO_BACKEND) };
})(this);
