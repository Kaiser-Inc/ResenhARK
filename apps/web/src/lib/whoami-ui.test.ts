import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HUEHINT_CONFIG,
  DEFAULT_TALECLUE_CONFIG,
  DEFAULT_WHOAMI_CONFIG,
  type RoomView,
  type WhoamiView,
} from "@resenhark/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LobbyPanel } from "../components/lobby/lobby-panel";
import { WhoamiBoard } from "../components/whoami/whoami-board";
import { gameErrorMessage } from "./game-errors";
import { GAME_RULES, currentSettings } from "./game-rules";

type Player = WhoamiView["players"][number];
const player = (id: string, patch: Partial<Player> = {}): Player => ({
  id,
  online: true,
  wrote: false,
  hasWord: true,
  word: `palavra-${id}`,
  authorId: "ana",
  solvedMs: null,
  guesses: [],
  guessCount: 0,
  totalMs: 0,
  ...patch,
});
const hidden = { word: null, authorId: null };
const view: WhoamiView = {
  phase: "guessing",
  config: DEFAULT_WHOAMI_CONFIG,
  round: 1,
  deadline: 300_000,
  players: [player("ana", hidden), player("bia"), player("caio", { authorId: "bia" })],
  myWritten: null,
  cooldownUntil: null,
  questions: [],
  rounds: [],
  ranking: [],
  winners: [],
  endReason: null,
};
const room: RoomView = {
  code: "ABCDE",
  you: "ana",
  ownerId: "ana",
  members: ["ana", "bia", "caio"].map((id, index) => ({
    id,
    name: ["Ana", "Bia", "Caio"][index],
    avatar: { hue: index * 120, shape: "round" as const },
    online: true,
    isOwner: index === 0,
    role: "player" as const,
  })),
  lobby: {
    selectedGame: "whoami",
    taleclueConfig: DEFAULT_TALECLUE_CONFIG,
    whoamiConfig: DEFAULT_WHOAMI_CONFIG,
    huehintConfig: DEFAULT_HUEHINT_CONFIG,
    config: { targetCards: 10, contestSeconds: 10, guessSeconds: 60, maxPlayers: 15 },
    playlist: { source: "default", name: "Baralho da galera", count: 40 },
    remaining: 40,
    smallPlaylist: false,
    source: "genres",
    genres: [],
    myGenres: [],
    genreMode: "votes",
    decades: [],
    available: 40,
    galeraFallback: true,
  },
  game: null,
  serverNow: 0,
};
const send = async () => ({ ok: true as const });

function render(patch: Partial<WhoamiView> = {}, you = "ana") {
  return renderToStaticMarkup(
    createElement(WhoamiBoard, {
      room: { ...room, you, game: { type: "whoami", view: { ...view, ...patch } } },
      events: [],
      send,
      connected: true,
      clock: { now: () => 1000, sync: () => {} },
    }),
  );
}

test("in the round you see ??? for yourself and every other word with its author", () => {
  const markup = render();
  assert.match(markup, /\?\?\?/);
  assert.match(markup, /palavra-bia/);
  assert.match(markup, /palavra-caio/);
  assert.match(markup, /por Bia/);
  assert.match(markup, /04:59/);
  assert.match(markup, /Palpitar/);
});

test("without a word, or watching, the board explains why and has no guess field", () => {
  const wordless = render({
    players: [player("ana", { ...hidden, hasWord: false }), player("bia"), player("caio")],
  });
  assert.match(wordless, /Você ficou sem palavra nesta rodada/);
  assert.doesNotMatch(wordless, /Palpitar/);
  const spectator = render({}, "zed");
  assert.match(spectator, /Você está assistindo/);
  assert.doesNotMatch(spectator, /Palpitar|Perguntar/);
});

test("who solved sees the word and the time instead of the guess field", () => {
  const solved = player("ana", { word: "Pelé", authorId: "bia", solvedMs: 133_000 });
  const markup = render({ players: [solved, player("bia")] });
  assert.match(markup, /Pelé/);
  assert.match(markup, /02:13/);
  assert.doesNotMatch(markup, /Palpitar|Perguntar/);
});

test("only the author sees the button to accept a guess, and not after the solve", () => {
  const guesses = [{ id: "g1", text: "Edson", atMs: 5000 }];
  const players = (patch: Partial<Player> = {}) => [
    player("ana", hidden),
    player("bia", { guesses, guessCount: 1, ...patch }),
    player("caio"),
  ];
  assert.match(render({ players: players() }), /Aceitar/);
  assert.match(render({ players: players(), phase: "reveal" }), /Aceitar/);
  assert.doesNotMatch(render({ players: players() }, "caio"), /Aceitar/);
  assert.doesNotMatch(render({ players: players({ solvedMs: 1 }) }), /Aceitar/);
});

const writing = (wrote: string[]): Partial<WhoamiView> => ({
  phase: "writing",
  deadline: null,
  players: ["ana", "bia", "caio"].map((id) =>
    player(id, { ...hidden, hasWord: false, wrote: wrote.includes(id) }),
  ),
});

test("only the owner can start without who is missing, once there are 2 words", () => {
  assert.doesNotMatch(render(writing(["bia"])), /Começar sem quem falta/);
  assert.match(render(writing(["bia", "caio"])), /Começar sem quem falta/);
  assert.doesNotMatch(render(writing(["ana", "caio"]), "bia"), /Começar sem quem falta/);
  assert.match(render(writing(["bia", "caio"])), /Falta Ana\./);
  const four = [...(writing(["bia", "caio"]).players ?? []), player("zed")];
  assert.match(render({ ...writing([]), players: four }), /Faltam Ana e Alguém que saiu\./);
});

test("the last countdown keeps the field open to change the word", () => {
  const markup = render({
    ...writing(["ana", "bia", "caio"]),
    phase: "countdown",
    deadline: 4000,
    myWritten: "Pelé",
  });
  assert.match(markup, /Começa em/);
  assert.match(markup, /Trocar palavra/);
});

const question = {
  id: "q1",
  askerId: "bia",
  text: "Sou brasileira?",
  atMs: 0,
  quick: { yes: ["caio"], no: [], kinda: [] },
  tips: [{ playerId: "caio", text: "quase isso" }],
};

test("a pending question shows the asker's word, the answers and who gave them", () => {
  const markup = render({ questions: [question] });
  assert.match(markup, /Sou brasileira\?/);
  assert.match(markup, /quase isso/);
  assert.match(markup, /Sim: Caio/);
  assert.match(markup, /aria-pressed="false"/);
  assert.doesNotMatch(render({ questions: [question] }, "zed"), /aria-pressed/);
});

test("the podium shares tied positions and explains a game without a winner", () => {
  const over: Partial<WhoamiView> = {
    phase: "game-over",
    deadline: null,
    endReason: "rounds-done",
    winners: ["ana", "bia"],
    ranking: [
      { playerId: "ana", position: 1, totalMs: 60_000, solved: 1 },
      { playerId: "bia", position: 1, totalMs: 60_000, solved: 1 },
      { playerId: "caio", position: 3, totalMs: 300_000, solved: 0 },
    ],
  };
  const markup = render(over);
  assert.match(markup, /Ana e Bia venceram/);
  assert.match(markup, /Outra rodada/);
  assert.match(render({ ...over, winners: [], endReason: "ended" }), /O dono encerrou a partida/);
  assert.match(render({ ...over, winners: [] }), /Ninguém descobriu/);
});

const lobby = (online: number) =>
  renderToStaticMarkup(
    createElement(LobbyPanel, {
      room: { ...room, members: room.members.map((m, i) => ({ ...m, online: i < online })) },
      send,
      connected: true,
    }),
  );

test("the lobby offers minutes and rounds, and asks for 2 players", () => {
  assert.match(lobby(2), /Minutos por rodada/);
  assert.match(lobby(2), /Rodadas/);
  assert.match(lobby(1), /pelo menos 2 jogadores/);
  assert.doesNotMatch(lobby(2), /pelo menos 2 jogadores/);
});

test("errors and rules speak whoami's language", () => {
  assert.match(gameErrorMessage("not-enough-players", "whoami"), /2 jogadores/);
  assert.match(gameErrorMessage("not-enough-players", "taleclue"), /3 jogadores/);
  assert.match(gameErrorMessage("already-guessed", "whoami"), /já foi descoberta/);
  assert.equal(GAME_RULES.whoami.name, "$sudo whoami");
  assert.match(GAME_RULES.whoami.players, /2 a 12/);
  assert.match(GAME_RULES.whoami.rules.join(" "), /compartilh\S+ a tela/);
  assert.deepEqual(currentSettings({ type: "whoami", config: { minutes: 7, rounds: 3 } }), [
    "Tempo por rodada: 7 min",
    "Rodadas: 3",
  ]);
});
