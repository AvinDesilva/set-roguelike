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
    USER_ALREADY_EXISTS: 'That username is taken.',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'That username is taken.',
  };

  // `client` is the Amplify backend SDK's client, or null when there is no backend.
  function create(client, storage) {
    const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch (e) { return null; } };
    const write = (k, v) => {
      try { v === null ? storage.removeItem(k) : storage.setItem(k, JSON.stringify(v)); } catch (e) { /* not kept */ }
    };
    // Who is signed in, kept here so screens can ask without waiting. The SDK keeps the session.
    let user = client && read(USER);
    let sending = null;
    const remember = (next) => { user = next; write(USER, next); };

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

    async function rpc(fn, args) {
      if (!user) throw new Error('Sign in first.');
      try {
        return await call(() => client.rpc('terino_' + fn, args));
      } catch (e) {
        // A session that has ended leaves the request as a visitor's, which is refused.
        if (e.status === 401 || e.status === 403) {
          const session = await call(() => client.auth.getSession()).catch(() => undefined);
          if (session && !session.session) {
            remember(null);
            throw new Error('You were signed out. Sign in again.');
          }
        }
        throw e;
      }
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
      // Makes the player's row. Safe to repeat, so an interrupted sign-up heals on sign-in.
      try { await rpc('join'); } catch (e) { remember(null); throw e; }
      flush();
    }

    // Finished runs wait here until the server has them, so a dead signal loses nothing.
    function flush() {
      sending = sending || (async () => {
        for (;;) {
          const queue = read(PENDING) || [];
          const run = user && queue.find((r) => r.player === user.id);
          if (!run) return !!user;
          const { player, ...args } = run;
          try {
            await rpc('submit', args);
          } catch (e) {
            // Kept for later, unless the server refused the run itself.
            if (e.status !== 400) return false;
          }
          const sent = JSON.stringify(run);
          const left = read(PENDING) || [];
          left.splice(left.findIndex((r) => JSON.stringify(r) === sent), 1);
          write(PENDING, left);
        }
      })().finally(() => (sending = null));
      return sending;
    }

    return {
      ready: !!client,
      user: () => user && { ...user },
      signUp: (name, password) => enter('signUp', name, password),
      signIn: (name, password) => enter('signIn', name, password),
      async signOut() {
        remember(null);
        await call(() => client.auth.signOut()).catch(() => {});
      },
      submit(run) {
        write(PENDING, (read(PENDING) || []).concat({ player: user.id, ...run }).slice(-50));
        // A send already under way may have looked at the queue before this run joined it.
        return Promise.resolve(sending).then(flush);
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
    return root.amplifygen3.createClient(url, key);
  }

  if (typeof module !== 'undefined') module.exports = { create, DOMAIN };
  else root.Online = create(connect(root.TERINO_BACKEND), root.localStorage);
})(this);
