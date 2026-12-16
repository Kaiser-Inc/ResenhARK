# Hidden information

In Hitline, the song you are about to place is secret until the reveal, and so are the cards left in the deck. The server holds them and never sends them to a client that should not see them. This page covers how it works.

## What stays on the server

The full game state lives in Redis and in server memory: the whole deck with titles, artists, years, ISRCs and Spotify links, the drawn card, and the turn player's typed guess. None of that goes to a browser as is.

## A projection per viewer

The server never sends the state. Each time it broadcasts, it builds a `RoomView` for each connected member with `projectRoom`, which calls `project` for the game. The view is built field by field. The code does not spread a state object, so a new field in the state cannot reach the client by accident. A comment in `project.ts` marks this on purpose.

What a viewer receives about the game:

| Data | What the viewer sees |
|---|---|
| Deck | Only `deckCount`. Never the cards |
| Drawn card | Only `{ id, audioUrl }`. No title, artist, year, ISRC or link |
| Turn player's guess | The slot for everyone. The typed title and artist only for the turn player, until the reveal |
| Timelines | Public cards of every player: title, artists, year and Spotify link |
| Discards, last reveal | Public cards, because they were already shown |

The `id` of a drawn card is a random per-draw id, not the id of the card in the deck. A `card-drawn` event carries only that draw id.

Engine events follow the same rule. Events such as `card-drawn` and `audio-missing` carry no card data, and a card appears in an event only when it becomes public (`card-skipped`, `card-bought`, `card-revealed`).

When a hidden card leaves play unrevealed (the turn player goes offline or is removed), it goes back to the bottom of the deck and no event names it.

Projection tests (`project.test.ts`, `project-room.test.ts`) check these rules.

## Huehint: the secret color

In Huehint, the round's color and the guesses are the secret. `apps/api/src/app/games/huehint/project.ts` follows the same field-by-field rule.

| Data | What the viewer sees |
|---|---|
| Colors of future rounds | Nothing. They exist only in the server state |
| Current color, before the reveal | Only the giver, in `hint` and `guessing`. In solo, only the player, during the 5 s `memorize` phase |
| Other players' guesses, before the reveal | Only who guessed (`submitted`), never the color. Your own guess comes back as `myGuess` |
| Revealed rounds | Everything: color, hint, guesses and scores, in `rounds` |

The giver does not see the guesses before the reveal either, so they cannot react to them on the call.

Every member receives the same events, so no Huehint event carries the color or a guess before the reveal. `round-started` names only the round and the giver, and `guess-submitted` names only the player. The color first appears in an event inside `round-revealed`.

Scores are computed on the server. Projection tests (`games/huehint/project.test.ts`) check every phase for the giver, a guesser and a spectator, and they check the events. Socket tests (`realtime/huehint.integration.test.ts`) check what each connected client receives.

## Taleclue: hands, authorship and votes

In Taleclue, the secrets are every player's hand, who played which card on the table, and who voted for what. `apps/api/src/app/games/taleclue/project.ts` follows the same field-by-field rule.

| Data | What the viewer sees |
|---|---|
| Hands | Only your own, in `hand`. A spectator never has one |
| Cards on the table, before the reveal | In `vote`, the card ids in table order and nothing else: no owner, and no mark for the narrator's card. `myCards` lists only your own |
| Who has acted | Ids in `acted`, never the card or the vote |
| Votes, before the reveal | Only your own, in `myVote` |
| Revealed rounds | Everything: owners, votes, points and board moves, in `rounds` |

The narrator's card and the decoys are shuffled with the server's random generator, so the order says nothing about authorship.

No Taleclue event carries a card or a vote before the reveal. `clue-given` names only the clue, `decoy-played` and `vote-cast` name only the player, and `round-revealed` is the first event with owners and votes. A decoy played by the server for an absent player is marked `auto: true`, which says that the player did not play but not which card the server chose.

Projection tests (`games/taleclue/project.test.ts`) check every phase for the narrator, a player and a spectator, and they check the events. Socket tests (`realtime/taleclue.integration.test.ts`) record every `room:state` payload that each of 5 connected clients receives during a round and check that none shows a foreign card, an owner or a vote before the reveal.

## Whoami: a secret from one person

In `$sudo whoami` the secret is inverted: everyone may see a player's word except that player. `apps/api/src/app/games/whoami/project.ts` follows the same field-by-field rule.

| Data | What the viewer sees |
|---|---|
| Words being written | Only your own, in `myWritten`. For the others, `wrote` says whether they have written |
| Your word, before you solve it | `null`, and so is its author |
| The others' words | Visible from the start of the round. A spectator sees all of them |
| Guesses and questions | Everyone's, with the limits in [Realtime events](../reference/realtime-events.md#whoamiview) |
| Revealed rounds | Words, authors and times, in `rounds` |

No whoami event carries a word, a guess or a question. The server also refuses a tip that contains the asker's word.

What people type elsewhere is outside this protection. Someone can write the word in the room chat, or in a question of their own, and a player who shares their screen on a call shows everyone's words.

Projection tests (`games/whoami/project.test.ts`) check the phases and the events. Socket tests (`realtime/whoami.integration.test.ts`) check what each connected client receives.

## Audio without a leak

The clip must reach a browser `<audio>` element without revealing the song. The server uses its own endpoint.

1. The projection gives each viewer an `audioUrl` of the form `/audio/<drawId>?m=<memberId>&t=<ticket>`.
2. The ticket is `HMAC-SHA256(SESSION_SECRET, drawId + "\n" + memberId)`, base64url. It is tied to one draw and one member. It is also sent only in that member's own projection.
3. `GET /audio/:drawId` verifies the ticket in constant time. It then checks that the draw is the room's current draw and that the member is still in the room.
4. If all checks pass, the server finds a preview URL (Deezer by ISRC, then iTunes by artist and title), downloads the bytes and sends them itself. The provider URL, which would name the song, never reaches the client.

Every failure returns the same `404 { error: "not-found" }`: bad ticket, old draw, removed member, missing preview. A caller cannot tell which check failed.

The response carries `Cache-Control: no-store`. It supports one `Range` header, so browsers can seek, and answers `416` for an invalid range. The server keeps the last 20 downloaded clips in memory, so five people hearing the same card cause one download.

## The provider host allowlist

Before downloading a preview, the server checks the URL (`isAllowedAudioUrl` in `fetch-audio.ts`):

- The scheme must be `https`.
- The host must end in `dzcdn.net`, `itunes.apple.com` or `mzstatic.com`.

Anything else throws, so a bad provider response cannot make the server call an arbitrary host. The download also refuses redirects (`redirect: "error"`), stops after 10 seconds and caps the size at 2 MB. An empty body counts as a missing preview.

## Hitline genre votes

The room stores each member's genre vote by member id, but the lobby view carries only a count per genre and the viewer's own vote (`myGenres`). Nobody sees who voted for what, and the owner sees the same counts as everyone else.

## What the client never receives

- The contents or order of the deck.
- The title, artist, year, ISRC or Spotify link of the drawn card before the reveal.
- The provider's preview URL.
- Other members' session tokens or audio tickets.
- The turn player's typed guess text before the reveal, for anyone but the turn player.
- In Taleclue, other players' hands, who played each card on the table and who voted for what, until the reveal.
- In whoami, your own word and its author until you solve it or the round is revealed, and the words the others are writing before the round opens.
- Who voted for which Hitline genre.
- In Huehint, the current color before the reveal (except for the giver, or the solo player while memorizing), the colors of future rounds, and other players' guesses before the reveal.

The chat renders as text, never as HTML.
