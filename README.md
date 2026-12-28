# Terino

A roguelike card-matching game to play solo or pass around among up to five players. Each player gets a fresh, timed board, finds one match, and spends the points in their own shop.

## Play

Open `index.html` in a browser. There is nothing to build or install.

## Hosting

The game is static files, so any static host can serve it. `amplify.jsonc` sets it up for AWS Amplify: connect this repository in the Amplify console and every push to `main` deploys. `build.sh` copies the game's files into `dist`; new kinds of files (images, sounds) must be added to it. The font is Jersey (`jersey-*.woff2`), used under the SIL Open Font License.

Best scores and games in progress are saved in the browser, per web address.

## Accounts and friends

A player can make an account (username and password with no email, or Google), add friends by username and compare best solo scores for each setup. Pass-the-phone games are not counted. It runs on the app's Amplify backend: sign-in is set up in `amplify.jsonc`, and the tables and their access rules are in `migrations/`, which each deployment applies. A migration that has run can't be edited, so changes go in a new file.

The backend was added to the Amplify app on 2026-12-27. A git push deploys to it but never creates one, so a new copy of the app needs `aws amplifygen3 app edit --app <name> --backend add` first. The Friends tab is hidden in any build without a backend. On the free plan Amplify pauses a backend nobody has used for 7 days; `aws amplifygen3 backend resume --app set-roguelike` wakes it. Google sign-in is set up in `amplify.jsonc` with a public client ID. Its secret is `GOOGLE_CLIENT_SECRET`, stored in Amplify as a secret BACKEND variable for both production and preview, never in this repository; a deployment fails without it. To rotate it, add a new secret in Google Cloud, store it with `aws amplifygen3 var set GOOGLE_CLIENT_SECRET --secret --scope BACKEND --app set-roguelike --env production --env preview`, and redeploy. Google players pick a username, and `privacy.html` says what is kept. Scores are worked out on the phone, so someone determined could fake one. The database only limits them to a sensible range.

## Biscuit

Biscuit, a little robot pup, sets each floor's challenge and runs the shop. The art is in `dog.js`.

## Rules

- A run lasts 8, 12 or 16 floors. Players take turns, each climbing their own map.
- Floors come in acts of four, and the fourth is a boss floor.
- What a match must be worth to count, by act (normal floors / boss): any / 30, then 30 / 45, then 45 / 60. A fourth act stays at 45 / 60. Upgrades count toward it.
- Once per act you can skip a floor from the shop: no risk, but no points or shop either. Boss floors can't be skipped.
- Each boss has its own gimmick, in a new order every run: Lights out (a dark row that moves), Zoomies (cards swap places), Short fuse (wrong picks cost 10 seconds), Power cut (no charms or hint) or Double fetch (find two matches).
- Miss the clock and you lose a heart. Four misses and you are out.
- The clock loses 3 seconds every 3 floors (never below 10, before upgrades).
- A match scores chips × mult. Each card adds 5 chips plus bonuses. Each differing trait adds 1 mult, and combos add or multiply more.
- Time bonus (optional): a match earns up to 20 extra points for the share of the clock left. It doesn't count toward a floor's minimum, and solo best scores are kept apart.
- Shop: charms (pet gear that boosts colors, shapes, fills or combos, plus two new shapes and two tools) and spare hearts. A player holds three charms and can sell them for half.
- In a group, a player far behind can buy a trick against the leader, and a distant last place gets +1 mult.
- Highest score among the players still standing wins.
- Solo: survive every floor and beat your best score for that setup.

## Code

- `rules.js`: cards, matching, dealing, scoring, shop. Tuning numbers are in `CONFIG` and `UPGRADES`.
- `game.js`: screens and turn flow.
- `styles.css`: layout. `dither.css`: the look on top of it (navy and pale, ordered dithering, raised tiles). Dither stays off faces that carry text.
- `fx.js`: the dithered backdrop, the lit solid shapes and the press ripple. `ACTS` and `TIERS` set how big a ripple each press gets.
- `online.js`, `friends.js`: accounts and the Friends tab.
- `CONFIG.previewDuringHandoff`: set to `true` to let the next player study their board while taking the phone.

## Test

```
node --test tests/*.test.js
```
