# $sudo whoami rules

These are the rules as the server implements them in `apps/api/src/app/games/whoami` (`engine.ts`, `draw.ts`, `words.ts`, `project.ts`). Each player writes a person, a character or a concept, and the server hands it to someone else. Everyone sees the word of everyone but themselves. The player with the lowest total time wins. There are no points.

## Setup

- The owner picks the game with `lobby:select-game`, sets the options below and starts it. It needs no playlist and no deck.
- Players are the online members, in join order, up to 12. Everyone else is a spectator. Fewer than 2 online members return `not-enough-players` from `game:start`.

| Option | Values | Default |
|---|---|---|
| `mode` | `rotation` (everyone guesses at once) or `spotlight` (one player at a time) | `rotation` |
| `minutes` | Rotation: 3, 5 or 7 per round. Spotlight: 2, 3 or 5 per turn | 5 in rotation, 3 in spotlight |
| `rounds` | 1, 2 or 3 | 2 |

Changing the mode in the lobby resets `minutes` to that mode's default. A config saved before the modes existed reads as rotation.

The longest rotation game has 3 rounds of 7 minutes: 21 minutes of guessing, plus the writing, which has no limit, and 18 s per round for the countdown and the reveal. The default game has at most 10 minutes of guessing. In spotlight every player gets a turn each round, so the longest game is `minutes × players × rounds`: 180 minutes with 12 players, 5 minutes and 3 rounds. The lobby shows this estimate.

## A round

A round moves through `writing`, `countdown`, `guessing` and `reveal`. The game ends in `game-over`.

1. **Writing** (`writing`, no time limit). Each player writes one word or phrase of 1 to 40 characters. The others see only that the player has written. Writing again replaces the word, up to the end of the countdown. When the last word arrives, the countdown starts. With 2 or more words, the owner can start without the missing ones (`game:start-round`).
2. **Countdown** (`countdown`, 3 s). The words can still change. A player who was missing can still write and enter the draw.
3. **Guessing** (`guessing`, `minutes`). The words are drawn and everyone guesses at once. The round closes early when every player with a word has solved it.
4. **Reveal** (`reveal`, 15 s). Words, authors and times become public. The next round, or the podium, opens on its own.

A player who wrote nothing has no word in that round. They see the others' words and answer questions, and the round adds its full time to their total.

## Spotlight mode

Spotlight keeps the writing, the draw and the reveal of a round, and splits the guessing into turns.

1. When the round opens, the server draws the turn order among the players with a word (`turns`) and opens the first turn (`focus`).
2. **Turn** (`guessing`, `minutes`). Its clock starts at 0. Only the focus asks, guesses and gives up; anyone else gets `not-your-turn`. The others answer the focus's questions only.
3. The turn ends when the focus solves the word, when time runs out, when the focus gives up (`give-up`), when the owner skips it (`game:skip-turn`) or when the focus leaves. Only a solve records a time; the others count as the full `minutes`.
4. **Turn reveal** (`turn-reveal`, 5 s). Everyone, the focus included, sees the word of the turn that ended. Then a 3 s `countdown` opens the next turn.
5. The last turn goes straight to the 15 s round reveal.

The focus's own word stays hidden from them until their turn ends. The author can still accept a refused guess from an earlier turn: it records that player's time and leaves the current turn running.

## The draw

- Nobody gets the word they wrote. The authors form one random cycle, and each one gets the word of the author before them.
- With the same 3 or more authors in consecutive rounds, no one gets a word from the same author twice in a row. With 2 authors the pair always repeats.

## Guesses

- A guess has 1 to 40 characters and everyone sees it. The comparison ignores case and accents and accepts typos up to 20% of the length of the word, the same rule as a Hitline title. A word with symbols, such as `C++` or an emoji, keeps its symbols in the comparison.
- A wrong guess costs no time penalty. It blocks that player's next guess for 3 s (`cooldown`).
- The author of the word can accept a wrong guess, for example when it is a synonym or when the group is playing on a call. The time that counts is the moment the guess was sent. Accepting works until the end of the reveal. Anyone else gets `not-author`.
- After solving, a player can still answer the others but cannot guess or ask (`already-guessed`).

## Questions

Questions are optional, because a group on a call can ask out loud.

- A player who has not solved their word can ask as many questions as they want, of 1 to 120 characters, one every 2 s. Everyone sees them.
- Every other player can answer: yes, no, more or less, or a written tip of 1 to 80 characters. Each player has one answer per question, and a new one replaces it.
- A tip that contains the asker's word returns `word-leak`.
- Answers close when the asker solves the word or the round ends.

## Ranking

- A player's total is the sum of their times over the revealed rounds. A round they did not solve counts as the full `minutes`.
- The lowest total wins. Equal totals share the position. A player who solved nothing never wins, so a game where nobody solved anything has no winner.

## End of the game

- After the reveal of the last round: `endReason: "rounds-done"`.
- When fewer than 2 players remain: `endReason: "not-enough-players"`. The ranking of the revealed rounds decides the winner.
- When the owner ends it early with `game:end`: `endReason: "ended"` and no winners.

A round that did not reach the reveal does not count in the ranking.

## Absences

- The clock never pauses, even with nobody online. A player who reconnects gets the round in progress with the same deadline.
- An offline player still counts as missing during the writing. The owner can start without them.
- A player who leaves during `guessing` loses their place, and their questions go away. The word they wrote stays with whoever is guessing it, and nobody can accept a guess for it any more.
- A player who leaves before the draw takes their word with them. If that leaves fewer than 2 words during the countdown, the round goes back to writing.
- In spotlight, a focus who leaves ends their turn at once, with no time, and the next turn counts down. A player who leaves before their turn drops out of the order. Leaving during the countdown between turns never sends the round back to writing.
- A member who joins during a game is a spectator. Spectators see every word.
