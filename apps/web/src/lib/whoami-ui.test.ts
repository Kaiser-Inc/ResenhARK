import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HUEHINT_CONFIG,
  DEFAULT_TALECLUE_CONFIG,
  DEFAULT_WHOAMI_CONFIG,
  type RoomView,
  type WhoamiConfig,
  type WhoamiView,
} from "@resenhark/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LobbyPanel } from "../components/lobby/lobby-panel";
import { WhoamiBoard } from "../components/whoami/whoami-board";
import { gameErrorMessage } from "./game-errors";
import { GAME_RULES, currentSettings } from "./game-rules";
import { maxMinutes, splitQuestions, withMode } from "./whoami";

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
  turns: [],
  focus: null,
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

const lobby = (online: number, whoamiConfig: WhoamiConfig = DEFAULT_WHOAMI_CONFIG) =>
  renderToStaticMarkup(
    createElement(LobbyPanel, {
      room: {
        ...room,
        lobby: { ...room.lobby, whoamiConfig },
        members: room.members.map((m, i) => ({ ...m, online: i < online })),
      },
      send,
      connected: true,
    }),
  );

test("CA1: the lobby offers the mode, rotation first, with the longest the game can take", () => {
  assert.match(lobby(3), /Modo/);
  assert.match(lobby(3), /Rotação/);
  assert.match(lobby(3), /Até 10 min/);
});

test("CA4: in spotlight the limit is per turn and the estimate counts the players", () => {
  const spot: WhoamiConfig = { mode: "spotlight", minutes: 3, rounds: 2 };
  assert.match(lobby(3, spot), /Minutos por vez/);
  assert.match(lobby(3, spot), /Jogador da rodada/);
  assert.match(lobby(3, spot), /Até 18 min/);
  assert.match(lobby(2, spot), /Até 12 min/);
});

test("CA4: the estimate counts at most 12 players", () => {
  const spot: WhoamiConfig = { mode: "spotlight", minutes: 5, rounds: 3 };
  assert.equal(maxMinutes(spot, 20), 180);
  assert.equal(maxMinutes(DEFAULT_WHOAMI_CONFIG, 20), 10);
});

test("CA2: changing the mode resets the minutes to that mode's default", () => {
  assert.deepEqual(withMode(DEFAULT_WHOAMI_CONFIG, "spotlight"), {
    mode: "spotlight",
    minutes: 3,
    rounds: 2,
  });
  assert.deepEqual(withMode({ mode: "spotlight", minutes: 2, rounds: 1 }, "rotation"), {
    mode: "rotation",
    minutes: 5,
    rounds: 1,
  });
});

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
  assert.deepEqual(
    currentSettings({ type: "whoami", config: { mode: "rotation", minutes: 7, rounds: 3 } }),
    ["Modo: Rotação", "Tempo por rodada: 7 min", "Rodadas: 3"],
  );
  assert.deepEqual(
    currentSettings({ type: "whoami", config: { mode: "spotlight", minutes: 2, rounds: 1 } }),
    ["Modo: Jogador da rodada", "Tempo por vez: 2 min", "Rodadas: 1"],
  );
});

const spot: Partial<WhoamiView> = {
  config: { mode: "spotlight", minutes: 3, rounds: 2 },
  turns: ["bia", "ana", "caio"],
  focus: "bia",
};

test("spotlight: the focus asks, guesses and can give up", () => {
  const markup = render({ ...spot, focus: "ana", turns: ["ana", "bia", "caio"] });
  assert.match(markup, /Sua vez/);
  assert.match(markup, /Palpitar/);
  assert.match(markup, /Pergunte ao time/);
  assert.match(markup, /Desistir/);
  assert.doesNotMatch(markup, /Pular vez/);
});

test("spotlight: the others only answer, and the owner can skip the turn", () => {
  const owner = render(spot);
  assert.match(owner, /Vez de (<[^>]+>)?Bia/);
  assert.match(owner, /Pular vez/);
  assert.doesNotMatch(owner, /Palpitar|Pergunte ao time|Desistir/);
  const guest = render(spot, "caio");
  assert.match(guest, /Vez de (<[^>]+>)?Bia/);
  assert.doesNotMatch(guest, /Pular vez|Desistir|Palpitar/);
});

test("spotlight: the grid follows the turn order and marks whose turn it is", () => {
  const markup = render(spot);
  const order = ["Bia", "Ana", "Caio"].map((name) => markup.indexOf(`data-player="${name}"`));
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  assert.match(markup, /Na vez/);
});

test("spotlight: between turns everyone sees the word that just ended and the next countdown", () => {
  const solved = render({
    ...spot,
    phase: "turn-reveal",
    deadline: 6000,
    players: [
      player("ana", hidden),
      player("bia", { word: "Pelé", solvedMs: 83_000 }),
      player("caio"),
    ],
  });
  assert.match(solved, /Bia era/);
  assert.match(solved, /Pelé/);
  assert.match(solved, /Descobriu em 01:23/);
  assert.match(solved, /Próxima vez em/);
  const missed = render({ ...spot, phase: "turn-reveal", deadline: 6000 });
  assert.match(missed, /Não descobriu/);
});

test("spotlight: only the focus's unanswered questions wait for you", () => {
  const question = (id: string, askerId: string) => ({
    id,
    askerId,
    text: `pergunta de ${askerId}`,
    atMs: 0,
    quick: { yes: [], no: [], kinda: [] },
    tips: [],
  });
  const { pending } = splitQuestions(
    { ...view, ...spot, questions: [question("q1", "bia"), question("q2", "caio")] },
    "ana",
  );
  assert.deepEqual(
    pending.map((q) => q.id),
    ["q1"],
  );
});

test("a turn refused to someone else is explained", () => {
  assert.match(gameErrorMessage("not-your-turn", "whoami"), /vez/);
});
