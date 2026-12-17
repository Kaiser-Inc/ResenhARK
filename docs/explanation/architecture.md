# Architecture

ResenhARK is a monorepo with three packages: `apps/api` (the server), `apps/web` (the interface) and `packages/shared` (the contracts both sides import). This page explains how the server keeps rooms and games consistent.

## The server is the authority

The web app holds no game logic. It sends intents ("draw", "lock this guess") and renders what the server sends back. The game engines (Hitline, Huehint, Taleclue, whoami) run only on the server, and so does the scoring. `packages/shared` carries Zod schemas and types for intents, views and events, not the engine.

Every change follows the same path:

1. Load the room from Redis.
2. Run `tick` to settle any deadline that already passed.
3. Run the intent (`apply`).
4. Save the room to Redis. This is the commit boundary.
5. Send each connected member a `room:state` snapshot projected for that member.

The snapshot is the truth for the screen, and the events that come with it only trigger animations. A client that reconnects receives the current snapshot.

```mermaid
flowchart LR
  Web["web (Next.js)"] -- "HTTP: create / join" --> Api
  Web <-- "Socket.IO: intents, room:state" --> Api
  subgraph Api["api (Fastify + Socket.IO)"]
    GW["socket gateway"] --> Hub["RoomHub: queue per room"]
    Hub --> Engine["engine: create / apply / tick"]
    Hub --> Project["project: view per member"]
  end
  Hub <--> Redis[("Redis")]
  Api -. "playlist import" .-> Spotify[Spotify]
  Api -. "preview audio" .-> Previews["Deezer, iTunes"]
```

## One queue per room

`RoomHub.mutate` runs every change to a room through a promise queue held in memory, one queue per room code. Changes to the same room run one at a time, in order. Different rooms do not wait for each other.

Inside the queue, the `tick` runs before the intent. Time passing is not part of the intent, so the tick is saved even when the intent fails.

Two things stay outside the queue because they call the network: the Spotify playlist import and the audio preview lookup. After the import finishes, a short mutation stores the result. After a card is drawn, a lookup checks for a preview and, if none exists, a follow-up mutation drops the card.

A failed mutation does not block the next one in the queue.

## Redis keys

All room data expires 6 hours after the last activity. Each mutation renews the time to live (`touch`).

| Key | Type | Content | Expiry |
|---|---|---|---|
| `room:<code>` | string (JSON) | The whole room: members, lobby, played set, the game state including the hidden deck | 6 h, renewed |
| `chat:<code>` | list | The last 200 messages (`LPUSH` plus `LTRIM`) | 6 h, renewed |
| `session:<token>` | string (JSON) | `{ code, memberId }` | 6 h, renewed |
| `member-sessions:<code>:<memberId>` | set | Tokens of a member, to revoke them on kick or leave | 6 h, renewed |
| `draw:<drawId>` | string | The room code of a drawn card, so `/audio` can find it | 6 h |
| `admin:<token>` | string | A logged-in admin | 1 h |
| `oauth-state:<state>` | string | A pending Spotify authorization, single use | 10 min |
| `spotify:refresh` | string | The Spotify refresh token | none |

The room is one JSON document. The game state sits inside it, so a save stores the room and the game together.

## The Hitline engine

The engine in `apps/api/src/app/games/hitline/engine.ts` is made of pure functions. They take the clock (`now`), a random generator and an id generator as arguments, so tests control time and shuffling.

| Function | Job |
|---|---|
| `create(config, playerIds, deck, ctx)` | Builds the first state: shuffles the deck and the turn order, deals one card and 2 tokens per player |
| `apply(state, actorId, action, ctx)` | Applies one action and returns `{ ok, state, events }` or `{ ok: false, error }` with a rule error. It never mutates its input |
| `tick(state, ctx)` | Settles every deadline that has passed (contest, guess, offline turn player) and returns the new state and events |
| `project(state, viewerId)` | Returns what that viewer may see. See [Hidden information](hidden-information.md) |

The Huehint engine in `games/huehint/engine.ts` has the same shape. Its `create(config, playerIds, ctx)` takes no deck: it shuffles the giver order and draws every round's color up front. `color.ts` holds the CIEDE2000 scoring and `palette.ts` the color draw. See [Huehint rules](../reference/huehint-rules.md).

The Taleclue engine in `games/taleclue/engine.ts` also takes its deck as a parameter: `create(config, playerIds, deck, ctx)` receives card ids, and the gateway builds that list from `TALECLUE_CARDS` and the room's card memory (`deck.ts`). `scoring.ts` scores a round and builds the reveal steps as pure functions. See [Taleclue rules](../reference/taleclue-rules.md).

The whoami engine in `games/whoami/engine.ts` takes no deck either: the players write the words. `draw.ts` hands them out and `words.ts` compares guesses and checks tips. The engine does not know who owns the room, so the gateway checks the owner in `game:start-round` and sends the action as the system. See [$sudo whoami rules](../reference/whoami-rules.md) and [why the questions live in the engine](../product/adr/0001-whoami-questions-in-engine.md).

Deadlines are absolute timestamps stored in the state. After each commit, the hub arms one `setTimeout` per room for the next deadline (`roomDeadline`, which also covers the owner handover). When it fires, it runs an empty mutation, so the `tick` runs inside the queue like everything else. A stale timer does nothing, because the tick decides from the state.

## The Hitline genre catalog

The genres source plays from a catalog of about 5,900 songs (`games/hitline/catalog.json`). The catalog stays out of the room. The API loads it once at boot and passes it to the gateway and to `projectRoom` as the `catalog` dependency of `createServer`, so tests can hand the server a small catalog of their own.

The room stores only the selection: the source, each member's genre vote, the owner's own list and the marked decades. When a game starts, pure functions in `games/hitline/pool.ts` filter the catalog by genre and decade and draw a bounded deck with equal shares per genre. The game then keeps the played keys of the cards it started with (`startKeys`).

Keeping the catalog out of the room is about Redis. The room is one JSON document saved on every mutation. A deck of 5,900 cards inside the game would make each save about 1.5 MB, on every move of every player. A drawn deck holds at most a few hundred cards, and `startKeys` keeps "Outra rodada" from marking the cards that were never dealt as played.

The lobby view counts the songs available per genre and per decade. Every viewer of a broadcast gets the same counts, so `projectRoom` computes them once per room state and shares them across the viewers. A mutation saves a new room object, which is what invalidates the counts.

A script outside the server builds the catalog, and a weekly workflow runs it. See [Update the Hitline catalog](../how-to/update-hitline-catalog.md).

## The room and game boundary

The room module (`apps/api/src/app/domain/room`) knows members, ownership, chat and the lobby. It stores a game as `{ type, state, playerIds }` and reads inside the state in one place only: the memory folds (`foldPlayed` compares the cards a Hitline game started with to what is left in its deck, `foldTaleclueUsed` reads the cards Taleclue dealt) that carry what a finished game used into the lobby. Each game module (`games/hitline`, `games/huehint`, `games/taleclue`, `games/whoami`) knows nothing about members or sockets.

`games/registry.ts` holds the minimal game contract, extracted once Huehint became the second real game. Each game provides four pure functions with the same shape:

- `apply(state, actorId, action, ctx)`;
- `tick(state, ctx)`;
- `nextDeadline(state)`;
- `project(state, viewerId)`.

Each game also accepts the same room-driven actions (`set-online`, `remove`, `end`) and has an intent schema. `RoomHub`, `socket-gateway.ts`, `projectRoom` and `roomDeadline` call the registry's `applyGame`, `tickGame`, `gameDeadline`, `projectGame` and `parseIntent`, which route by `game.type`.

Starting a game stays game-specific in the gateway, because the preconditions differ: Hitline needs a deck, Huehint needs nothing. Scoring is internal to each engine. Hitline-only concerns (deck, played songs, audio) check `game.type === "hitline"` before they act. A third game adds its folder, an entry in `GAMES` and a member in the `ActiveGame`, `GameView` and `GameEvent` unions.

## Presence and ownership

A member is online while at least one socket is connected. The gateway counts connections up on connect and down on disconnect. A player who goes offline stays in the game. The engine marks them offline and applies the 30 second rule from [Hitline rules](../reference/hitline-rules.md).

If the owner stays offline for 60 seconds, the room passes to the next online member by join order. The tick does this and posts a system message.

## Recovery after a crash

The server keeps only timers and queues in memory. At boot, before it listens, `RoomHub.rehydrate()` goes through every `room:*` key:

1. It sets every member offline, because connection counts saved before a crash are ghosts. The first real connection flips a member back online.
2. It marks every player of a running game offline in the engine.
3. It arms each room's timer.

Rooms and games continue where they were. Deadlines that passed during the downtime are settled by the first tick. One room that fails to load does not stop the boot. Clients reconnect on their own with their session token and receive the current snapshot.

## Hosting shape

The API is one stateful process. Redis is the source of truth. The process keeps only the per-room queues, the timers, and the rate limiter counters. See [Known limits](known-limits.md) for what that rules out.
