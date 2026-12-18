# Product state

Last updated: 2026-12-18

## Current bet

`$sudo whoami`, the fourth game: each player guesses the person, character or concept someone else wrote for them, and the fastest guess wins. It works on a call and also without one, through questions inside the game. The first version is merged into `develop` ([pull request 18](https://github.com/Kaiser-Inc/ResenhARK/pull/18)). A second mode, spotlight, puts one player in focus per turn and times them alone; it is built on the branch `feat/whoami-spotlight` and waits for a play test. See the [spec](specs/whoami/spec.md).

Appetite: one development round. If it grows too much, custom sounds and animations go first.

## Done so far

- Rooms by 5-letter code, with name and avatar, no sign-up. Real-time chat.
- Hitline, with the genre catalog, the Baralho da galera and Spotify playlists.
- Huehint, in a group, as a cooperative duo or solo.
- Taleclue, with 200 illustrated cards.
- Home cards that flip correctly on Firefox ([issue 16](https://github.com/Kaiser-Inc/ResenhARK/issues/16), [pull request 17](https://github.com/Kaiser-Inc/ResenhARK/pull/17), merged into `develop`).
- CI on every pull request and push to `develop` and `main`.

## Next concrete step

Play both `$sudo whoami` modes with real people, adjust what comes up and open the spotlight pull request to `develop`.

## Blockers

None known.

## In progress outside the bet

- `develop` is ahead of `main` by pull requests 13 to 15 (CI and documentation), 17 (home cards) and 18 (`$sudo whoami`).

## Tracker

[GitHub issues](https://github.com/Kaiser-Inc/ResenhARK/issues)
