// Accounts and scores over Supabase's REST API. No screens here, so it runs in Node tests too.
(function (root) {
  'use strict';

  // Players pick a username, not an email. Supabase wants an address, so one is made up
  // under a name nobody can receive mail at. No mail is ever sent to it.
  const DOMAIN = 'players.set-roguelike.amplify.app';
  const SESSION = 'terino-session';
  const PENDING = 'terino-pending';
  const NAME = /^[a-z0-9_]{3,14}$/;
  const MESSAGES = {
    invalid_credentials: 'Wrong username or password.',
    user_already_exists: 'That username is taken.',
    weak_password: 'Use a longer password.',
    over_request_rate_limit: 'Too many tries. Wait a minute.',
  };

  function create({ url, key }, fetcher, storage) {
    const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch (e) { return null; } };
    const write = (k, v) => {
      try { v === null ? storage.removeItem(k) : storage.setItem(k, JSON.stringify(v)); } catch (e) { /* not kept */ }
    };
    let session = read(SESSION);
    let renewing = null;
    let sending = null;

    async function call(path, body, token) {
      let res;
      try {
        res = await fetcher(url + path, {
          method: 'POST',
          headers: { apikey: key, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
          body: JSON.stringify(body || {}),
        });
      } catch (e) {
        throw Object.assign(new Error('Can’t reach the server. Check your connection.'), { offline: true });
      }
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
      if (res.ok) return data;
      const message = MESSAGES[data?.error_code] || data?.msg || data?.message || 'The server said no. Try again.';
      throw Object.assign(new Error(message), { status: res.status, offline: res.status >= 500 });
    }

    function keep(data, name) {
      session = {
        id: data.user.id, name, access: data.access_token, refresh: data.refresh_token,
        expires: Date.now() + data.expires_in * 1000,
      };
      write(SESSION, session);
    }
    function forget() {
      session = null;
      write(SESSION, null);
    }

    // A token about to run out is swapped first. Only one swap runs at a time.
    async function token() {
      if (!session) throw new Error('Sign in first.');
      if (session.expires - Date.now() > 60000) return session.access;
      const { name, refresh } = session;
      renewing = renewing || call('/auth/v1/token?grant_type=refresh_token', { refresh_token: refresh })
        .then((data) => keep(data, name))
        .catch((e) => { if (!e.offline) forget(); throw e; })
        .finally(() => (renewing = null));
      await renewing;
      return session.access;
    }

    const rpc = async (fn, args) => call('/rest/v1/rpc/terino_' + fn, args, await token());

    async function enter(path, username, password) {
      const name = String(username).trim().toLowerCase();
      if (!NAME.test(name)) throw new Error('Usernames are 3 to 14 letters, numbers or _.');
      if (password.length < 8) throw new Error('Passwords need 8 characters or more.');
      const data = await call(path, { email: `${name}@${DOMAIN}`, password });
      if (!data?.access_token) throw new Error('Sign-up is not switched on yet.');
      keep(data, name);
      // Makes the player's row. Safe to repeat, so an interrupted sign-up heals on sign-in.
      try { await rpc('join'); } catch (e) { forget(); throw e; }
      flush();
    }

    // Finished runs wait here until the server has them, so a dead signal loses nothing.
    function flush() {
      sending = sending || (async () => {
        for (;;) {
          const queue = read(PENDING) || [];
          const run = session && queue.find((r) => r.player === session.id);
          if (!run) return true;
          const { player, ...args } = run;
          try {
            await rpc('submit', args);
          } catch (e) {
            // Kept for later, unless the server refused the run itself.
            if (e.offline || !session) return false;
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
      ready: !!(url && key),
      user: () => session && { id: session.id, name: session.name },
      signUp: (name, password) => enter('/auth/v1/signup', name, password),
      signIn: (name, password) => enter('/auth/v1/token?grant_type=password', name, password),
      async signOut() {
        const access = session?.access;
        forget();
        if (access) await call('/auth/v1/logout?scope=local', {}, access).catch(() => {});
      },
      submit(run) {
        write(PENDING, (read(PENDING) || []).concat({ player: session.id, ...run }).slice(-50));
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

  if (typeof module !== 'undefined') module.exports = { create, DOMAIN };
  else root.Online = create(root.TERINO_BACKEND || {}, (...a) => root.fetch(...a), root.localStorage);
})(this);
