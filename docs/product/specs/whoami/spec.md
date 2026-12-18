# $sudo whoami

Current behavior of the fourth game. The full rules are in [$sudo whoami rules](../../../reference/whoami-rules.md), and the reason for the questions inside the game is in [ADR 1](../../adr/0001-whoami-questions-in-engine.md).

## Lobby and start

- WHEN the owner picks the game, THE SYSTEM SHALL offer two modes, rotation and spotlight, with rotation as the default.
- WHILE the mode is rotation, THE SYSTEM SHALL offer 3, 5 or 7 minutes per round, with 5 as the default. WHILE the mode is spotlight, THE SYSTEM SHALL offer 2, 3 or 5 minutes per turn, with 3 as the default.
- THE SYSTEM SHALL offer 1, 2 or 3 rounds, with 2 as the default.
- WHEN the mode is spotlight, THE SYSTEM SHALL show the longest possible game for the people online.
- WHEN a saved config has no mode, THE SYSTEM SHALL read it as rotation.
- IF fewer than 2 people are online, THE SYSTEM SHALL refuse the start.
- WHEN a game starts with more than 12 people online, THE SYSTEM SHALL seat the 12 who joined first and leave the others as spectators.

## Writing

- WHEN a player sends a word of 1 to 40 characters, THE SYSTEM SHALL store it and show the others only that the player has written.
- WHILE the round has not opened, THE SYSTEM SHALL accept a replacement.
- WHEN the last word arrives, THE SYSTEM SHALL count down 3 s and open the round.
- WHILE there are 2 or more words, THE SYSTEM SHALL let the owner, and only the owner, start without the missing ones.
- WHEN a round opens without someone's word, THE SYSTEM SHALL leave that person without a word and add the full round time to their total.

## Draw

- THE SYSTEM SHALL give each author one word written by someone else.
- WHEN the same 3 or more authors play consecutive rounds, THE SYSTEM SHALL not repeat a pair of author and guesser from the previous round.

## Guesses

- WHEN a guess matches the word within the tolerance, THE SYSTEM SHALL record the time and show the word to the player.
- WHEN a guess is wrong, THE SYSTEM SHALL show it to everyone and refuse another from the same player for 3 s.
- WHEN the author accepts a refused guess, THE SYSTEM SHALL record the time at which that guess was sent.
- IF someone other than the author tries to accept a guess, THE SYSTEM SHALL refuse.

## Questions

- WHEN a player asks, THE SYSTEM SHALL show the question to everyone with the name of who asked.
- WHEN a player answers the same question again, THE SYSTEM SHALL replace their answer.
- IF a tip contains the asker's word, THE SYSTEM SHALL refuse it and tell its writer.
- WHEN a player solves their word, THE SYSTEM SHALL refuse new questions from them and keep accepting the answers they give.
- THE SYSTEM SHALL send each person all of their own questions and the 5 latest of each other player.

## Spotlight

- WHEN a spotlight round opens, THE SYSTEM SHALL draw a turn order among the players with a word and give the first turn to the first of them.
- WHILE a turn is open, THE SYSTEM SHALL let only the focus ask, guess and give up, and let the others answer only the focus's questions.
- WHEN the focus solves the word, THE SYSTEM SHALL record the time measured from the start of their turn.
- WHEN the focus gives up, the owner skips the turn, the focus leaves or the turn's time ends, THE SYSTEM SHALL end the turn without a time, counting the full turn.
- WHEN a turn ends and another remains, THE SYSTEM SHALL show the word of that turn to everyone for 5 s and then count down 3 s to the next turn.
- WHEN the last turn ends, THE SYSTEM SHALL open the round reveal.
- IF anyone other than the focus asks, guesses or gives up, THE SYSTEM SHALL refuse with `not-your-turn`.
- IF anyone other than the owner skips a turn, THE SYSTEM SHALL refuse.

## Secret

- WHILE a player has not solved their word and the round is open, THE SYSTEM SHALL keep the word and its author out of every game state and event sent to them, except for what other people type. In spotlight, the word shows once the player's turn ends.

## End

- WHEN everyone with a word has solved it, or the time ends, THE SYSTEM SHALL reveal words, authors and times for 15 s.
- WHEN the last reveal ends, THE SYSTEM SHALL order the podium by the lowest sum of times, with ties sharing the position.
- IF the owner ends the game, or nobody solved anything, THE SYSTEM SHALL finish without a winner.

## Presence

- WHEN a player drops and comes back, THE SYSTEM SHALL show the round in progress with the right clock.
- WHEN a player leaves during the guessing, THE SYSTEM SHALL keep the word they wrote in play.
- WHEN fewer than 2 players remain, THE SYSTEM SHALL end the game.

## Interface

- THE SYSTEM SHALL keep the clock and the guess field visible while the page scrolls.
- THE SYSTEM SHALL list the questions waiting for the viewer's answer before the others.
- WHEN 10 s remain, THE SYSTEM SHALL announce it to screen readers.
- WHERE the person prefers reduced motion, THE SYSTEM SHALL show the revealed word without typing it and skip the confetti.
