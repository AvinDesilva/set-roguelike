// The Friends tab: signing in, the friends leaderboard and adding friends.
(function (root) {
  'use strict';
  const O = root.Online;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const form = { username: '', password: '', friend: '', nickname: '' };
  let google = false; // whether the backend offers Google sign-in
  let page = 'scores'; // scores | people
  let setup = null; // which leaderboard is showing
  let rows = null, people = null; // null while loading
  let failed = false; // the last load got no answer
  let note = '', working = false, ask = 0;
  let redraw = () => {};

  // Runs a request, then redraws. A reply that arrives after a newer load is dropped.
  async function load() {
    const mine = ++ask;
    if (!O.user()) return redraw();
    failed = false;
    try {
      await O.flush();
      const [board, list] = await Promise.all([O.board(setup.floors, setup.mode, setup.secs), O.friends()]);
      if (mine !== ask) return;
      rows = board;
      people = list;
    } catch (e) {
      if (mine !== ask) return;
      note = e.message;
      failed = true;
    }
    redraw();
  }

  async function act(work) {
    if (working) return;
    working = true;
    note = '';
    redraw();
    try { await work(); } catch (e) { note = e.message; }
    working = false;
    await load();
  }

  const field = (key, label, type, extra = '') =>
    `<input class="field" id="f-${key}" data-field="${key}" type="${type}" placeholder="${label}" aria-label="${label}"
      autocapitalize="none" autocorrect="off" spellcheck="false" ${extra} value="${esc(form[key])}">`;
  const status = () => (note ? `<p class="status" role="status">${esc(note)}</p>` : '');

  // After Google, the one thing left is the name friends will see.
  function pickName() {
    return `<p class="muted">Pick the username your friends will see. They never see your Google name or email.</p>
      ${field('nickname', 'Username', 'text', 'maxlength="14" autocomplete="off"')}
      ${status()}
      <div class="go">
        <button class="primary" data-act="claim" ${working ? 'disabled' : ''}>Save username</button>
        <button data-act="signout">Cancel</button>
      </div>`;
  }

  function signedOut() {
    if (O.unnamed()) return pickName();
    return `<p class="muted">Make an account to save your solo best scores and compare them with friends. You can play without one.</p>
      ${field('username', 'Username', 'text', 'maxlength="14" autocomplete="username"')}
      ${field('password', 'Password (8 or more)', 'password', 'autocomplete="current-password"')}
      <p class="muted small">${google ? 'With a username' : ''}${google ? ', no' : 'No'} email is asked for, so a forgotten password can’t be reset.</p>
      ${status()}
      <div class="go">
        <button class="primary" data-act="signin" ${working ? 'disabled' : ''}>Sign in</button>
        <button data-act="signup" ${working ? 'disabled' : ''}>Create account</button>
      </div>
      ${google ? `<div class="go"><button data-act="google" ${working ? 'disabled' : ''}>Continue with Google</button></div>
      <p class="muted small"><a href="privacy.html">What we keep</a></p>` : ''}`;
  }

  const pick = (key, options) =>
    `<select data-setup="${key}" aria-label="${key === 'floors' ? 'Run length' : key === 'mode' ? 'Matching rule' : 'Seconds per turn'}">${
      options.map(([v, label]) => `<option value="${v}" ${setup[key] === v ? 'selected' : ''}>${label}</option>`).join('')}</select>`;

  function scores() {
    const list = !rows ? `<p class="muted">${failed ? 'Couldn’t load.' : 'Fetching…'}</p>`
      : !rows.length ? '<p class="muted">No scores for this setup yet. Finish a solo run to set one.</p>'
      : `<ol class="board-list">${rows.map((r, i) =>
        `<li class="${r.me ? 'me' : ''}"><i>${i + 1}</i><span>${esc(r.name)}</span><em>${r.cleared ? 'cleared' : ''}</em><b>${r.score}</b></li>`).join('')}</ol>`;
    return `<div class="picks">${pick('floors', [[8, '8 floors'], [12, '12 floors'], [16, '16 floors']])}
      ${pick('mode', [['classic', 'Classic'], ['strict', 'All different']])}
      ${pick('secs', [[30, '30 sec'], [60, '60 sec'], [90, '90 sec']])}</div>
      ${list}`;
  }

  function friendList() {
    const row = (p) => {
      const yes = p.state === 'asked' ? `<button data-act="accept" data-id="${p.id}">Accept</button>` : '';
      const no = `<button data-act="unfriend" data-id="${p.id}" aria-label="${
        p.state === 'asked' ? 'Decline' : p.state === 'sent' ? 'Cancel request to' : 'Remove'} ${esc(p.name)}">✕</button>`;
      const about = p.state === 'asked' ? 'wants to be friends' : p.state === 'sent' ? 'not answered yet' : '';
      return `<li><span>${esc(p.name)}</span><em>${about}</em>${yes}${no}</li>`;
    };
    // Requests waiting on you come first.
    const list = !people ? `<p class="muted">${failed ? 'Couldn’t load.' : 'Fetching…'}</p>`
      : !people.length ? '<p class="muted">No friends yet. Add one by their username.</p>'
      : `<ul class="board-list">${people.slice().sort((a, b) => (b.state === 'asked') - (a.state === 'asked')).map(row).join('')}</ul>`;
    return `<div class="add">${field('friend', 'Friend’s username', 'text', 'maxlength="14" autocomplete="off"')}
      <button data-act="addfriend" ${working ? 'disabled' : ''}>Add</button></div>
      ${list}`;
  }

  function signedIn() {
    const asked = people?.filter((p) => p.state === 'asked').length;
    return `<div class="row"><p>Signed in as <b>${esc(O.user().name)}</b></p><button class="quiet" data-act="signout">Sign out</button></div>
      <div class="seg">${[['scores', 'Leaderboard'], ['people', asked ? `Friends (${asked} new)` : 'Friends']].map(([v, label]) =>
        `<button data-act="page" data-v="${v}" aria-pressed="${page === v}">${label}</button>`).join('')}</div>
      ${status()}
      ${page === 'scores' ? scores() : friendList()}
      <p class="muted small foot">Solo runs on this phone count for you. Sign out before lending it.</p>`;
  }

  const credentials = () => [form.username, form.password];
  const enter = (how) => act(async () => {
    await O[how](...credentials());
    form.password = '';
    rows = people = null;
    page = 'scores';
  });

  root.Friends = {
    ready: O.ready,
    // Called when the tab is opened. `current` is the setup on the New game tab.
    open(current, draw) {
      // A redraw replaces the screen, so put the caret back where someone was typing.
      redraw = () => {
        const was = document.activeElement;
        const id = was?.dataset?.field && was.id;
        const caret = id ? [was.selectionStart, was.selectionEnd] : null;
        draw();
        const now = id && document.getElementById(id);
        if (now) { now.focus(); now.setSelectionRange(...caret); }
      };
      setup = { floors: current.floors, mode: current.mode, secs: current.secs };
      note = '';
      // Signed out there is nothing to fetch, and the caller draws the tab itself. Drawing it
      // here as well would replace the screen before its entrance had played.
      if (O.user()) load();
      else if (!google) O.hasGoogle().then((yes) => { if (yes) { google = true; redraw(); } });
    },
    // On the page Google sent the browser back to. Call open() first.
    returning: () => O.returning(),
    finish: () => act(() => O.resume()),
    html: () => (O.user() ? signedIn() : signedOut()),
    quip: () => (O.user() ? 'Let’s see who’s top dog.' : 'Sign in and prove it.'),
    input(el) {
      if (el.dataset.field) form[el.dataset.field] = el.value;
    },
    change(el) {
      const key = el.dataset.setup;
      if (!key) return;
      setup[key] = key === 'mode' ? el.value : +el.value;
      rows = null;
      note = '';
      redraw();
      load();
    },
    enter(el) {
      if (el.dataset.field === 'friend') root.Friends.actions.addfriend();
      else if (el.dataset.field === 'nickname') root.Friends.actions.claim();
      else if (el.dataset.field) enter('signIn');
    },
    actions: {
      signin: () => enter('signIn'),
      signup: () => enter('signUp'),
      google: () => act(async () => { location.assign(await O.google(`${location.origin}/`)); }),
      claim: () => act(async () => {
        await O.claim(form.nickname);
        form.nickname = '';
        rows = people = null;
        page = 'scores';
      }),
      signout: () => act(async () => { await O.signOut(); rows = people = null; }),
      page(el) { page = el.dataset.v; note = ''; redraw(); load(); },
      addfriend: () => act(async () => {
        const name = form.friend.trim();
        if (!name) return;
        const result = await O.add(name);
        note = result === 'friend' ? `You and ${name.toLowerCase()} are friends.` : 'Request sent.';
        form.friend = '';
      }),
      accept: (el) => act(() => O.accept(el.dataset.id)),
      unfriend: (el) => act(() => O.remove(el.dataset.id)),
    },
  };
})(this);
