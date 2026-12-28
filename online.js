// Accounts and scores on the app's Amplify backend. No screens here, so it runs in Node tests too.
(function (root) {
  'use strict';

  // Players pick a username, not an email. Sign-in wants an address, so one is made up
  // under a name nobody can receive mail at. No mail is ever sent to it.
  const DOMAIN = 'players.set-roguelike.amplify.app';
  const USER = 'terino-user';
  const PENDING = 'terino-pending';
  const NAME = /^[a-z0-9_]{3,14}$/;
  const OFFLINE = 'Can’t reach the server. Check your connection.';
  const MESSAGES = {
    INVALID_EMAIL_OR_PASSWORD: 'Wrong username or password.',
    USER_ALREADY_EXISTS: 'That username is taken. If it’s yours, press Sign in.',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'That username is taken. If it’s yours, press Sign in.',
  };

  // `client` is the Amplify backend SDK's client, or null when there is no backend.
  function create(client, storage) {
    const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch (e) { return null; } };
    const write = (k, v) => {
      try { v === null ? storage.removeItem(k) : storage.setItem(k, JSON.stringify(v)); } catch (e) { /* not kept */ }
    };
    // Who is signed in, kept so screens can ask without waiting. The SDK keeps the session.
    // Read from storage each time, as another tab may have signed in as someone else.
    const current = () => (client ? read(USER) : null);
    const remember = (next) => write(USER, next);
    let joined = null; // the player whose row is known to exist
    let sending = null;
    const refused = new Set(); // runs the server turned down

    // Runs one SDK call and turns every kind of failure into an Error with a plain message.
    async function call(work) {
      let res;
      try { res = await work(); } catch (e) { res = { error: e, status: e?.status }; }
      if (!res?.error) return res?.data;
      const { error } = res;
      const status = res.status ?? error.status ?? 0;
      const offline = !status || status >= 500 || status === 429;
      const message = status === 429 ? 'Too many tries. Wait a minute.'
        : offline ? OFFLINE : MESSAGES[error.code] || error.message || 'The server said no. Try again.';
      throw Object.assign(new Error(message), { status, offline });
    }

    async function send(fn, args) {
      try {
        return await call(() => client.rpc('terino_' + fn, args));
      } catch (e) {
        // A session that has ended leaves the request as a visitor's, which is refused.
        if (e.status === 401 || e.status === 403) {
          const session = await call(() => client.auth.getSession()).catch(() => undefined);
          if (session && !session.session) {
            remember(null);
            joined = null;
            throw new Error('You were signed out. Sign in again.');
          }
        }
        throw e;
      }
    }

    // Makes the player's row first if need be, so a sign-up cut off half way heals itself.
    async function rpc(fn, args) {
      const user = current();
      if (!user) throw new Error('Sign in first.');
      if (joined !== user.id) {
        await send('join');
        joined = user.id;
      }
      return fn === 'join' ? undefined : send(fn, args);
    }

    async function enter(how, username, password) {
      const name = String(username).trim().toLowerCase();
      if (!NAME.test(name)) throw new Error('Usernames are 3 to 14 letters, numbers or _.');
      if (password.length < 8) throw new Error('Passwords need 8 characters or more.');
      const email = `${name}@${DOMAIN}`;
      const data = await call(() => (how === 'signUp'
        ? client.auth.signUp.email({ email, password, name })
        : client.auth.signIn.email({ email, password })));
      const id = data?.user?.id;
      if (!id) throw new Error('The server said no. Try again.');
      remember({ id, name });
      joined = null;
      await rpc('join');
      flush();
    }

    // Finished runs wait here until the server has them, so a dead signal loses nothing.
    function flush() {
      sending = sending || (async () => {
        for (;;) {
          const queue = read(PENDING) || [];
          const user = current();
          if (!user) return 'signedout';
          const run = queue.find((r) => r.player === user.id);
          if (!run) return 'sent';
          const { player, ...args } = run;
          try {
            await rpc('submit', args);
          } catch (e) {
            // Kept for later, unless the server refused the run itself.
            if (e.status !== 400) return current() ? 'waiting' : 'signedout';
            refused.add(JSON.stringify(run));
          }
          const sent = JSON.stringify(run);
          const left = read(PENDING) || [];
          const at = left.findIndex((r) => JSON.stringify(r) === sent);
          if (at >= 0) left.splice(at, 1);
          write(PENDING, left);
        }
      })().finally(() => (sending = null));
      return sending;
    }

    return {
      ready: !!client,
      user: current,
      signUp: (name, password) => enter('signUp', name, password),
      signIn: (name, password) => enter('signIn', name, password),
      async signOut() {
        remember(null);
        joined = null;
        await call(() => client.auth.signOut()).catch(() => {});
      },
      submit(run) {
        const queued = { player: current().id, ...run };
        write(PENDING, (read(PENDING) || []).concat(queued).slice(-50));
        // A send already under way may have looked at the queue before this run joined it.
        // Answers 'sent', 'waiting', 'signedout' or 'rejected'.
        return Promise.resolve(sending).then(flush)
          .then((result) => (refused.has(JSON.stringify(queued)) ? 'rejected' : result));
      },
      flush,
      board: (floors, mode, secs) => rpc('board', { floors, mode, secs }),
      friends: () => rpc('friends'),
      add: (name) => rpc('add', { name: String(name).trim().toLowerCase() }),
      accept: (other) => rpc('accept', { other }),
      remove: (other) => rpc('remove', { other }),
    };
  }

  // The build writes config.js and copies the SDK. Without them, accounts stay hidden.
  function connect({ url, key } = {}) {
    if (!url || !key || !root.amplifygen3) return null;
    try { return root.amplifygen3.createClient(url, key); } catch (e) { return null; }
  }

  // A browser that blocks site storage throws on the mere mention of it. The game still
  // has to load there, so fall back to remembering for this visit only.
  function storageOrMemory() {
    try {
      if (root.localStorage) return root.localStorage;
    } catch (e) { /* blocked */ }
    const kept = new Map();
    return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  }

  if (typeof module !== 'undefined') module.exports = { create, DOMAIN };
  else root.Online = create(connect(root.TERINO_BACKEND), storageOrMemory());
})(this);
