# 1. Whoami questions live in the game engine

Date: 2026-12-16

Status: accepted

## Context

`$sudo whoami` needs a place to ask questions that also works without a call. The room already has a chat, with a history of 200 messages, stored apart from the game.

Questions need more than the chat offers. They have structured answers, one per player and replaceable. They close when the asker solves the word. A tip cannot contain the word, and only the engine knows the word.

## Decision

Questions and answers are part of the whoami state. They travel as `game:action` intents and come back inside `room:state`. The room chat does not change.

Every change sends a full snapshot to each member, so the projection limits what goes out: all of the viewer's own questions, and the 5 latest of each other player. The same reasoning limits guesses to the 20 latest per player, with the total in `guessCount`.

## Consequences

- The rules for questions are pure functions, tested like the rest of the engine.
- A player who reconnects gets the questions with the snapshot, with no second history to load.
- The questions disappear with the round. Only words, authors and times reach the podium.
- The state in Redis keeps every question and guess of the open round. A pause of 2 s between questions and 3 s between wrong guesses limits the growth.
- A player's older questions leave the others' screens after 5 newer ones.
- The room chat does not check for the word, so a player can still give it away there.
