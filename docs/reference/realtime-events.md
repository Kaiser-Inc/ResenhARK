# Realtime events and HTTP routes

The contracts live in `packages/shared/src` (`realtime.ts`, `hitline.ts`, `huehint.ts`, `taleclue.ts`, `whoami.ts`, `room.ts`). The handlers are in `apps/api/src/app/realtime/socket-gateway.ts` and `apps/api/src/app/http/routes`.

## Join flow

1. `POST /rooms` (create) or `POST /rooms/:code/members` (join) returns a `memberId` and a `sessionToken`. The web app stores the token in `localStorage`.
2. The client opens a Socket.IO connection with `auth: { sessionToken }`.
3. The server sends `chat:history`, then `room:state` snapshots after every change.

An unknown or revoked token fails the handshake with the error message `invalid-session`.

## Client to server (Socket.IO)

Every intent takes an optional acknowledgement callback. Its argument is an `Ack`:

```ts
type Ack = { ok: true } | { ok: false; error: ErrorCode };
```

A failed intent never changes state. The state comes back through `room:state`, not through the ack. A client-side `timeout` code means the emit got no ack in time.

| Event | Payload | Who | Errors |
|---|---|---|---|
| `chat:send` | `{ text: string }`, 1 to 500 characters after trim | Any member | `invalid-message`, `rate-limited`, `invalid-session`, `server-error` |
| `room:leave` | none | Any member | `invalid-session` |
| `room:kick` | `{ targetId: string }` | Owner | `invalid-input`, `not-owner`, `invalid-target` |
| `lobby:select-game` | `{ game: "hitline" \| "huehint" \| "taleclue" \| "whoami" }` | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `lobby:configure` | `HitlineConfig` (below) | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `lobby:configure-huehint` | `HuehintConfig` (below) | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `lobby:configure-taleclue` | `TaleclueConfig` (below) | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `lobby:configure-whoami` | `WhoamiConfig` (below) | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `lobby:import` | `{ link: string }`, 1 to 500 characters | Owner, no game running | `invalid-input`, `room-not-found`, `not-owner`, `game-running`, `playlist-invalid-link`, `playlist-no-access`, `playlist-empty`, `spotify-disconnected` |
| `lobby:reset-played` | none | Owner, no game running | `not-owner`, `game-running` |
| `lobby:use-default-deck` | none | Owner, no game running | `not-owner`, `game-running` |
| `lobby:set-source` | `{ source: "genres" \| "galera" }` | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `lobby:vote-genres` | `{ genres: number[] }`, ids from `HITLINE_GENRES`, at most 22 | Any member, no game running | `invalid-input`, `game-running` |
| `lobby:set-genres` | `{ genres: number[] }`, same rules | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `lobby:follow-votes` | none | Owner, no game running | `not-owner`, `game-running` |
| `lobby:set-decades` | `{ decades: Decade[] }`, at least one | Owner, no game running | `invalid-input`, `not-owner`, `game-running` |
| `game:start` | none | Owner, no game running. Starts the selected game | `not-owner`, `game-running`, for Hitline only `playlist-empty`, `playlist-exhausted`, for Taleclue and whoami `not-enough-players`, and for Taleclue only `no-deck` |
| `game:start-round` | none | Owner, whoami running, phase `writing`. Starts the round without the missing words | `not-owner`, `no-game`, `wrong-phase`, `not-enough-players` (fewer than 2 words) |
| `game:skip-turn` | none | Owner, whoami running in spotlight, phase `guessing`. Ends the focus's turn with no time | `not-owner`, `no-game`, `wrong-phase` |
| `game:end` | none | Owner, game running | `not-owner`, `no-game` |
| `game:reset` | none | Owner, game finished | `not-owner`, `no-game` |
| `game:action` | `HitlineIntent`, `HuehintIntent`, `TaleclueIntent` or `WhoamiIntent` (below), validated against the running game | Players | `invalid-input`, `no-game`, and the rule errors below |

A Hitline room has three song sources: the genre catalog (`genres`, the default for a new room), the built-in "Baralho da galera" (`galera`) and an imported Spotify playlist (`playlist`). `lobby:set-source` switches between the first two, and `lobby:import` sets the third. Changing the source clears the played set and removes a finished game. Picking the source that is already active changes nothing. `lobby:use-default-deck` is the older name for `lobby:set-source` with `galera`, and it still works.

`lobby:vote-genres` replaces the sender's own vote, and an empty list removes it. `lobby:set-genres` gives the owner a fixed list, and `lobby:follow-votes` drops it so the list follows the votes again. `lobby:set-decades` applies to all three sources. Duplicate ids in any of these lists are removed. Votes, genres and decades do not touch the played set. The rules behind them are in [Hitline rules](hitline-rules.md#setup).

`game:reset` is the "Outra rodada" button: it clears the finished game and keeps the source and the played set. `lobby:reset-played` is "Recomeçar músicas".

`room:leave` and `room:kick` remove the member from a running game. When a leaving member owns the room, the next online member becomes the owner. The kicked member receives `room:kicked`, and the server disconnects their sockets and revokes their sessions.

### `HitlineConfig`

```ts
{
  targetCards: number;    // 5 to 15, default 10
  contestSeconds: number; // 5 to 60, default 15
  guessSeconds: number;   // 30 to 300, default 120
  maxPlayers: number;     // 1 to 15, default 15
}
```

All four values are integers.

### `TaleclueConfig`

```ts
{
  targetPoints: number; // 10 to 50, default 30
  clueSeconds: number;  // 30 to 180, default 90
  decoySeconds: number; // 20 to 120, default 60
  voteSeconds: number;  // 20 to 120, default 60
  maxPlayers: number;   // 3 to 8, default 8
}
```

All five values are integers.

### `HitlineIntent`

Sent in `game:action`.

| `type` | Extra fields | Rule |
|---|---|---|
| `draw` | none | Turn player, phase `turn-start` |
| `skip` | none | Turn player, phase `guessing`, costs 1 token |
| `buy` | none | Turn player, phase `turn-start` or `guessing`, costs 3 tokens, once per turn |
| `lock-guess` | `slot: number` (integer, 0 or more), `title: string` (up to 100), `artist: string` (up to 100) | Turn player, phase `guessing` |
| `contest` | `slot: number` (integer, 0 or more) | Other players, phase `contest`, costs 1 token |
| `pass` | none | Other players, phase `contest` |

Rule errors: `not-a-player`, `not-your-turn`, `wrong-phase`, `insufficient-tokens`, `already-bought`, `slot-taken`, `invalid-slot`, `already-decided`. The full rules are in [Hitline rules](hitline-rules.md).

### `HuehintConfig`

```ts
{
  turnsPerPlayer: number; // 1 to 5, default 2
  hintSeconds: number;    // 15 to 90, default 30
  guessSeconds: number;   // 20 to 120, default 45
  maxPlayers: number;     // 2 to 15, default 15
}
```

All four values are integers.

### `HuehintIntent`

Sent in `game:action`. A color is `Hsb`: `{ h: 0 to 359, s: 0 to 100, b: 0 to 100 }`, integers.

| `type` | Extra fields | Rule |
|---|---|---|
| `give-hint` | `hint: string` | Giver, phase `hint`, once. The hint must pass `isValidHint`: 1 to 30 characters after trim, at most 4 words, no digit and no `#` |
| `guess` | `color: Hsb` | Players except the giver, phase `guessing`, once |
| `next-round` | none | The player of a solo game, phase `reveal`. Starts the next round at once instead of waiting for the 12 s. Anything else returns `wrong-phase` |

Rule errors: `not-a-player`, `not-your-turn`, `wrong-phase`, `invalid-hint`, `already-guessed`. The full rules are in [Huehint rules](huehint-rules.md).

### `TaleclueIntent`

Sent in `game:action`. Card ids are strings from `TALECLUE_CARDS`.

| `type` | Extra fields | Rule |
|---|---|---|
| `give-clue` | `cardId: string`, `clue: string` | Narrator, phase `clue`, once. The card must be in the hand. The clue must pass `isValidClue`: 1 to 30 characters after trim, digits allowed |
| `play-decoys` | `cardIds: string[]` | Players except the narrator, phase `decoy`, once. Exactly `decoyCount` distinct cards from the hand (1, or 2 with 3 players) |
| `vote` | `cardId: string` | Players except the narrator, phase `vote`, once. The card must be on the table and not yours |

Rule errors: `not-a-player`, `not-your-turn`, `wrong-phase`, `invalid-hint`, `invalid-card`, `own-card`, `already-acted`. The full rules are in [Taleclue rules](taleclue-rules.md).

### `WhoamiConfig`

```ts
{
  mode: "rotation" | "spotlight"; // default "rotation"; a config without it reads as rotation
  minutes: 3 | 5 | 7;             // rotation: per round, default 5
                                  // spotlight: 2 | 3 | 5 per turn, default 3
  rounds: 1 | 2 | 3;              // default 2
}
```

### `WhoamiIntent`

Sent in `game:action`. Every text is trimmed and needs at least one visible character.

| `type` | Extra fields | Rule |
|---|---|---|
| `write-word` | `word: string`, up to 40 characters | Players, phases `writing` and `countdown`. Replaces the previous word |
| `guess` | `text: string`, up to 40 characters | Players with an unsolved word, phase `guessing`, at least 3 s after their last wrong guess. In spotlight, only the focus |
| `accept-guess` | `guessId: string` | The author of the word, phases `guessing`, `turn-reveal` and `reveal`. In spotlight, a guess from an earlier turn only records its time |
| `ask` | `text: string`, up to 120 characters | Players with an unsolved word, phase `guessing`, at least 2 s after their last question. In spotlight, only the focus |
| `answer` | `questionId: string`, `answer: { kind: "quick", value: "yes" \| "no" \| "kinda" } \| { kind: "tip", text: string }`, tip up to 80 characters | Players except the asker, phase `guessing`, until the asker solves the word. In spotlight, only the focus's questions. Replaces the player's previous answer |
| `give-up` | none | Spotlight only: the focus, phase `guessing`. Ends the turn with no time |

Rule errors: `not-a-player`, `not-your-turn`, `wrong-phase`, `no-word`, `already-guessed`, `cooldown`, `not-author`, `invalid-target`, `word-leak`. The full rules are in [$sudo whoami rules](whoami-rules.md).

## Server to client

| Event | Payload | Meaning |
|---|---|---|
| `room:state` | `{ room: RoomView; events: GameEvent[] }` | Snapshot for this member after every committed change, plus the game events that caused it. The snapshot is the truth for the screen. Events only trigger animations. |
| `chat:history` | `ChatMessage[]`, oldest first | Sent once after connecting, up to 200 messages. A message sent meanwhile may also arrive live, so clients dedupe by `id`. |
| `chat:message` | `ChatMessage` | A new message, user or system. |
| `room:kicked` | none | Sent to a kicked member just before the server disconnects them. |

### `RoomView`

```ts
{
  code: string;
  you: string;          // your memberId
  ownerId: string;
  members: { id; name; avatar; online: boolean; isOwner: boolean;
             role: "player" | "spectator" | "member" }[];
  lobby: { selectedGame: "hitline" | "huehint" | "taleclue" | "whoami";
           config: HitlineConfig;
           huehintConfig: HuehintConfig;
           taleclueConfig: TaleclueConfig;
           whoamiConfig: WhoamiConfig;
           playlist: { source: "default" | "playlist"; name: string; count: number };
           remaining: number;          // songs the next game can draw (source, decades, not played)
           smallPlaylist: boolean;     // remaining < min(online, maxPlayers) x targetCards x 2
           source: "genres" | "galera" | "playlist";
           genres: { id: number; name: string;
                     votes: number;       // members who voted for it, without names
                     selected: boolean;   // in the list the next game uses
                     available: number }[]; // catalog songs left in the marked decades
           myGenres: number[];            // the viewer's own vote
           genreMode: "votes" | "manual"; // manual once the owner set a list
           decades: { id: Decade; label: string; selected: boolean;
                      available: number }[]; // songs of the source in that decade, not played
           available: number;             // same as remaining
           galeraFallback: boolean };     // genres source, no genre listed: plays the Baralho da galera
  game: { type: "hitline"; view: HitlineView }
      | { type: "huehint"; view: HuehintView }
      | { type: "taleclue"; view: TaleclueView }
      | { type: "whoami"; view: WhoamiView }
      | null;
  serverNow: number;    // server clock in ms, for deadline countdowns
}
```

`role` is `member` while no game runs. During a game, players are `player` and everyone else is `spectator`.

`lobby.playlist` predates the song sources and stays for older clients. Its `source` is `default` for both the genre catalog and the Baralho da galera, and its `name` is "Catálogo de gêneros" while a genre list is active. New clients read `lobby.source`. `Decade` is `"pre60"` (before 1960) or `"1960s"` through `"2020s"`, and `"2020s"` also holds later years.

### `HitlineView`

| Field | Meaning |
|---|---|
| `phase` | `turn-start`, `guessing`, `contest` or `game-over` |
| `config` | The game's `HitlineConfig` |
| `turnPlayerId` | Whose turn it is, `null` after game over |
| `deckCount` | Cards left in the deck. Only the count, never the contents |
| `players[]` | `id`, `tokens`, `online`, `offlineDeadline` (turn player only, `null` otherwise or while online), `timeline` (public cards in year order) |
| `draw` | `{ id, audioUrl }` while a card is drawn, otherwise `null`. `audioUrl` is a signed path, see [Hidden information](../explanation/hidden-information.md) |
| `guess` | `{ slot }` for everyone, plus `title` and `artist` only for the turn player |
| `contests[]` | `{ playerId, slot }` |
| `passed[]` | Ids of players who passed |
| `bought` | Whether the turn player already bought this turn |
| `turnDeadline`, `contestDeadline` | Absolute timestamps in ms. `contestDeadline` is `null` outside the contest phase |
| `lastReveal` | The last reveal (`RevealView`), kept until the next draw |
| `discards[]` | Public cards that were discarded |
| `winners[]`, `endReason` | Set at game over. `endReason` is `target`, `deck-empty` or `ended` |

A `PublicCard` is `{ id, title, artists, year, spotifyUrl }`. A `RevealView` holds the card, `turnPlayerId`, `reason` (`resolved` or `timeout`), the turn player's `guess` with `correct`, `titleOk` and `artistOk`, the `contests` with `correct`, `receiverId` and `tokenAwarded`.

### `HuehintView`

| Field | Meaning |
|---|---|
| `mode` | `group` or `solo` |
| `cooperative` | `true` when the game started with exactly 2 players. The duo plays as a team and nobody wins alone |
| `team` | Cooperative games only, else `null`: `{ score, max, rank, won }`, with `score` and `max` in points with 2 decimals and `rank` from `S` to `E`. While playing it is the partial of the revealed rounds, and `won` is `false`. Only a game over with `endReason: "rounds-done"` carries the final result. A cooperative game that ends by `ended` or `not-enough-players` has `team: null` |
| `phase` | `hint`, `memorize` (solo), `guessing`, `reveal` or `game-over` |
| `config` | The game's `HuehintConfig` |
| `round`, `totalRounds` | 1-based current round and the round count. Departures can lower `totalRounds` |
| `giverId`, `nextGiverId` | Current and next giver. `null` in solo and after game over |
| `color` | The secret color. Set only for the giver in `hint` and `guessing`, and for the solo player in `memorize`. `null` for everyone else |
| `hint` | The hint once given, else `null` |
| `submitted[]` | Ids of who guessed this round. Never their colors |
| `myGuess` | Your own guess during `guessing`, else `null` |
| `deadline` | When the current phase ends, in ms. `null` while paused or after game over |
| `players[]` | `id`, `online`, `guessPoints`, `giverPoints`, `total`, in points with 2 decimals |
| `rounds[]` | Revealed rounds, oldest first (`HuehintRoundView`) |
| `winners[]`, `endReason` | Set at game over. `endReason` is `rounds-done`, `ended` or `not-enough-players`. Cooperative: every player when `team.won`, else empty |

A `HuehintRoundView` is `{ round, giverId, color, hint, outcome, guesses, giverScore }`. `outcome` is `revealed` or `no-hint`. `guesses` holds `{ playerId, color, score }`, with scores from 0 to 10. `giverScore` is the mean of the guesses (0 with none), or `null` for a `no-hint` round and in solo.

### `TaleclueView`

| Field | Meaning |
|---|---|
| `phase` | `clue`, `decoy`, `vote`, `reveal` or `game-over` |
| `config` | The game's `TaleclueConfig` |
| `round` | The current round, starting at 1. A void round uses its number |
| `narratorId`, `nextNarratorId` | Current and next narrator. `null` after game over |
| `clue` | The clue once given, else `null` |
| `decoyCount` | Cards each non-narrator plays this round: 1, or 2 with 3 players |
| `hand` | Your own cards. Empty for a spectator and after game over |
| `table` | Card ids on the table, in table order, only in `vote` and `reveal`. Never with an owner |
| `myCards` | Your cards on the table this round, the narrator's included. Use it to block votes on your own cards |
| `myVote` | Your vote in `vote` and `reveal`, else `null` |
| `acted[]` | Ids of who already acted in `decoy` or `vote`. Never what they did |
| `players[]` | `id`, `online`, `points`, `position` (`min(points, targetPoints)`) |
| `deadline` | When the current phase ends, in ms. `null` while paused or after game over |
| `rounds[]` | Revealed rounds, oldest first (`TaleclueRoundView`) |
| `winners[]`, `endReason` | Set at game over. `endReason` is `points`, `deck-empty`, `ended` or `not-enough-players` |

A `TaleclueRoundView` is `{ round, narratorId, clue, steps }`. `steps` always holds five entries, in this order: `card-flip` (`cards`: `cardId`, `ownerId`, `narrator`), `votes` (`votes`: `voterId`, `cardId`), `award-correct` (`outcome`: `some`, `all`, `none` or `no-votes`, and `awards`: `playerId`, `points`), `award-decoy` (`awards`) and `board-move` (`moves`: `playerId`, `from`, `to`). The client only animates them.

### `WhoamiView`

Built for one viewer by `games/whoami/project.ts`.

| Field | Content |
|---|---|
| `phase` | `writing`, `countdown`, `guessing`, `turn-reveal` (spotlight: the 5 s after a turn), `reveal` or `game-over` |
| `config`, `round` | The game's `WhoamiConfig` and the 1-based round |
| `deadline` | When the current phase ends, in ms. `null` while writing and after game over |
| `players[]` | `id`, `online`, `wrote`, `hasWord`, `word`, `authorId`, `solvedMs`, `guesses` (the 20 latest: `id`, `text`, `atMs`), `guessCount`, `totalMs`. The viewer's own `word` and `authorId` are `null` until they solve it, their spotlight turn ends or the reveal |
| `myWritten` | The word the viewer wrote for the round about to open, else `null` |
| `cooldownUntil` | Until when the viewer's next guess is refused, or `null` |
| `turns`, `focus` | Spotlight: the round's turn order and whose turn is open, counting down or just ended. `[]` and `null` in rotation and while writing |
| `questions[]` | All of the viewer's own, all of the spotlight focus's, and the 5 latest of each other player, oldest first: `id`, `askerId`, `text`, `atMs`, `quick` (player ids under `yes`, `no` and `kinda`), `tips` (`playerId`, `text`) |
| `rounds[]` | Revealed rounds, oldest first: `round`, `results` (`playerId`, `word`, `authorId`, `ms`, with `null` for a missing word or an unsolved one) |
| `ranking[]` | `playerId`, `position`, `totalMs`, `solved`, lowest total first |
| `winners[]`, `endReason` | Set at game over. `endReason` is `rounds-done`, `ended` or `not-enough-players` |

### `GameEvent`

Hitline events:

| `type` | Fields |
|---|---|
| `game-started` | none |
| `card-drawn` | `drawId` |
| `card-skipped` | `card` |
| `card-bought` | `playerId`, `card` |
| `guess-locked` | `slot` |
| `contest-opened` | `deadline` |
| `contested` | `playerId`, `slot` |
| `passed` | `playerId` |
| `card-revealed` | `reveal` |
| `turn-passed` | `playerId`, `reason` (`timeout`, `offline` or `removed`) |
| `audio-missing` | none |
| `game-over` | `winners`, `reason` |

Huehint events. None carries the secret color or a guess before the reveal, because every member receives the same events:

| `type` | Fields |
|---|---|
| `game-started` | none |
| `round-started` | `round` (1-based), `giverId` (`null` in solo) |
| `hint-given` | `hint` |
| `memorize-ended` | none (solo: the color hides and guessing opens) |
| `guess-submitted` | `playerId` |
| `round-revealed` | `round` (`HuehintRoundView`) |
| `round-canceled` | `giverId` (the giver left during the hint) |
| `game-over` | `winners`, `reason` |

Taleclue events. None carries a card or a vote before the reveal, because every member receives the same events:

| `type` | Fields |
|---|---|
| `game-started` | none |
| `round-started` | `round` (1-based), `narratorId` |
| `clue-given` | `clue` |
| `decoy-played` | `playerId`, `auto` (`true` when the server played for them) |
| `vote-cast` | `playerId` |
| `round-revealed` | `round` (`TaleclueRoundView`) |
| `round-voided` | `round`, `narratorId`, `reason` (`no-clue` or `narrator-left`) |
| `game-over` | `winners`, `reason` |

Whoami events. None carries a word, a guess or a question, because every member receives the same events:

| `type` | Fields |
|---|---|
| `game-started` | none |
| `word-written` | `playerId` |
| `countdown-started` | none |
| `guessing-opened` | `round` (1-based) |
| `guess-missed` | `playerId` |
| `word-solved` | `playerId`, `ms` |
| `question-asked` | `askerId` |
| `turn-opened` | `playerId` (spotlight) |
| `turn-ended` | `playerId`, `ms` (`null` without a solve; spotlight) |
| `whoami-revealed` | `round` |
| `writing-opened` | `round` |
| `game-over` | `winners`, `reason` |

### `ChatMessage`

```ts
| { id; kind: "user"; memberId; name; avatar; text; at }
| { id; kind: "system"; text; at }
```

System messages announce joins, leaves, kicks, a new owner, the start of a game and its winners. The texts are in Portuguese.

## `ErrorCode`

| Code | Meaning |
|---|---|
| `invalid-session` | Unknown session or the member no longer exists |
| `room-not-found` | The room expired or never existed |
| `name-taken` | Another member has the same name, ignoring case and accents |
| `room-full` | The room has 20 members |
| `not-owner` | The action needs the owner |
| `invalid-target` | Kick target is yourself or already gone. Whoami: the guess or question does not exist, or the question is yours |
| `rate-limited` | More than 5 chat messages in 5 s |
| `invalid-message` | Empty or longer than 500 characters |
| `invalid-input` | The payload failed validation |
| `spotify-disconnected` | No Spotify connection, or Spotify revoked it |
| `playlist-invalid-link` | The link is not a playlist link |
| `playlist-no-access` | The connected account cannot read the playlist |
| `playlist-empty` | The playlist has no usable tracks, or too few to start a game |
| `playlist-exhausted` | Every song was already played in this room |
| `no-deck` | Taleclue: the card deck is smaller than the game needs. Never sent for Hitline or Huehint |
| `game-running` | The action needs no running game |
| `no-game` | The action needs a game |
| `not-your-turn` | Only the turn player (Hitline) or the giver (Huehint hint) can do this, or the giver tried to guess. Whoami spotlight: only the focus asks, guesses or gives up |
| `wrong-phase` | The action does not apply in the current phase |
| `insufficient-tokens` | Not enough tokens |
| `already-bought` | One purchase per turn |
| `slot-taken` | Another player already holds this slot |
| `invalid-slot` | The slot does not exist |
| `already-decided` | You already contested or passed |
| `not-a-player` | You are a spectator |
| `invalid-hint` | Huehint: the hint breaks the length, word, digit or `#` rule. Taleclue: the clue is empty or longer than 30 characters |
| `already-guessed` | Huehint: you already guessed this round. Whoami: the word is already solved |
| `not-enough-players` | Taleclue: fewer than 3 members online at `game:start`. Whoami: fewer than 2, or fewer than 2 words at `game:start-round` |
| `invalid-card` | Taleclue: the card is not in your hand or on the table, or the number of decoys is wrong |
| `own-card` | Taleclue: you cannot vote for your own card |
| `already-acted` | Taleclue: you already acted in this phase |
| `no-word` | Whoami: you have no word to guess in this round |
| `cooldown` | Whoami: too soon after your last wrong guess (3 s) or question (2 s) |
| `not-author` | Whoami: only the author of the word can accept a guess |
| `word-leak` | Whoami: the tip contains the asker's word |
| `server-error` | Unexpected failure on the server |
| `timeout` | Client only: no ack arrived in time |

## HTTP routes

| Route | Body or query | Success | Errors |
|---|---|---|---|
| `GET /health` | none | `200 { status: "ok", redis: "ok" \| "down" }` | none |
| `POST /rooms` | `{ name, avatar }` | `201 { code, memberId, sessionToken }` | 400 on invalid body |
| `GET /rooms/:code` | none | `200 { code }` | `404 { error: "room-not-found" }` |
| `POST /rooms/:code/members` | `{ name, avatar }` | `201 { memberId, sessionToken }` | `404 room-not-found`, `409 name-taken` or `room-full` |
| `GET /audio/:drawId?m=<memberId>&t=<ticket>` | none | `200` full mp3 or `206` partial content, with `Cache-Control: no-store` and `Accept-Ranges: bytes` | `404 { error: "not-found" }` for every failure, `416` for an invalid range |
| `POST /admin/login` | `{ password }` | `200 { adminToken }` | `401 invalid-password`, `429 too-many-attempts` |
| `GET /admin/spotify/status` | Bearer `adminToken` | `200 { connected, configured }` | `401 unauthorized` |
| `POST /admin/spotify/authorize` | Bearer `adminToken` | `200 { authorizeUrl }` | `401 unauthorized`, `503 spotify-not-configured` |
| `GET /admin/spotify/callback?code&state` | none | `302` to `<WEB_URL>/admin/spotify?status=connected` | `302` to `?status=error` for a bad `state` or code, `503 spotify-not-configured` |
| `POST /admin/spotify/disconnect` | Bearer `adminToken` | `204` | `401 unauthorized` |

`name` is 1 to 20 characters after trim. `avatar` is `{ hue: 0 to 359, shape }`, where `shape` is one of `round`, `boxy`, `organic`, `cloud`, `sun`, `nub`, `capsule`, `triangle`, `hexagon`, `droplet`. A room code is 5 letters from `ABCDEFGHJKMNPQRSTUVWXYZ` (no `I`, `L` or `O`) and the API accepts it in any case.
