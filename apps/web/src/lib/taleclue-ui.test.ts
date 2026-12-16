import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HUEHINT_CONFIG,
  DEFAULT_TALECLUE_CONFIG,
  DEFAULT_WHOAMI_CONFIG,
  type GameEvent,
  type RoomView,
  type TaleclueView,
} from "@resenhark/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LobbyPanel } from "../components/lobby/lobby-panel";
import { TaleclueBoard } from "../components/taleclue/taleclue-board";
import { TaleclueScoreboard } from "../components/taleclue/taleclue-scoreboard";
import { gameErrorMessage } from "./game-errors";

const view: TaleclueView = {
  phase: "clue",
  config: DEFAULT_TALECLUE_CONFIG,
  round: 1,
  narratorId: "ana",
  nextNarratorId: "bia",
  clue: null,
  decoyCount: 2,
  hand: ["tc-010", "tc-011"],
  table: [],
  myCards: [],
  myVote: null,
  acted: [],
  players: ["ana", "bia", "caio"].map((id) => ({ id, online: true, points: 0, position: 0 })),
  deadline: 60000,
  rounds: [],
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
    selectedGame: "taleclue",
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
  game: { type: "taleclue", view },
  serverNow: 0,
};
function render(patch: Partial<TaleclueView> = {}, you = "ana", now = 1000) {
  return renderToStaticMarkup(
    createElement(TaleclueBoard, {
      room: { ...room, you, game: { type: "taleclue", view: { ...view, ...patch } } },
      events: [],
      send: async () => ({ ok: true as const }),
      connected: true,
      clock: { now: () => now, sync: () => {} },
    }),
  );
}
test("only the narrator gets a clue input while every player sees their own hand", () => {
  assert.match(render(), /Enviar pista/);
  assert.match(render(), /Sua mão/);
  assert.match(render(), /data-card-id="tc-010"/);
  assert.doesNotMatch(render({}, "bia"), /Enviar pista/);
  assert.match(render({}, "bia"), /Ana está pensando na pista/);
  assert.doesNotMatch(render({ table: ["tc-099"] }), /data-card-id="tc-099"/);
});
test("the narrator clue field precedes the hand in a full-width section", () => {
  const markup = render();
  assert.ok(markup.indexOf("<input") < markup.indexOf('aria-label="Sua mão"'));
  assert.match(markup, /data-clue-field/);
});
test("the projected clue precedes the table throughout decoy, vote and reveal", () => {
  for (const phase of ["decoy", "vote", "reveal"] as const) {
    const markup = render({ phase, clue: "Porta 42", rounds: phase === "reveal" ? [round] : [] });
    const table = phase === "reveal" ? 'aria-label="Revelação da rodada 1"' : 'aria-label="Mesa"';
    assert.ok(markup.indexOf("data-clue-display") >= 0);
    assert.ok(markup.indexOf("data-clue-display") < markup.indexOf(table));
  }
});
test("decoys use the projected count and submitted players have no send control", () => {
  const patch = { phase: "decoy" as const, clue: "Porta 42" };
  assert.match(render(patch, "bia"), /Escolha duas iscas/);
  assert.match(render({ ...patch, decoyCount: 1 }, "bia"), /Escolha uma isca/);
  assert.doesNotMatch(render(patch), /Jogar iscas/);
  assert.doesNotMatch(render({ ...patch, acted: ["bia"] }, "bia"), /Jogar iscas/);
});
test("the vote table blocks own cards and shows no current authors or other votes", () => {
  const markup = render(
    { phase: "vote", table: ["tc-001", "tc-002"], myCards: ["tc-002"], clue: "Porta 42" },
    "bia",
  );
  assert.match(markup, /Sua carta/);
  assert.match(markup, /aria-label="Carta 2"[^>]*disabled/);
  assert.doesNotMatch(markup, /data-owner-id|data-voter-id/);
  assert.doesNotMatch(render({ phase: "vote", myVote: "tc-001" }, "bia"), /Confirmar voto/);
});
const round = {
  round: 1,
  narratorId: "ana",
  clue: "Porta 42",
  steps: [
    {
      type: "card-flip" as const,
      cards: [
        { cardId: "tc-001", ownerId: "ana", narrator: true },
        { cardId: "tc-002", ownerId: "bia", narrator: false },
      ],
    },
    { type: "votes" as const, votes: [{ voterId: "caio", cardId: "tc-001" }] },
    {
      type: "award-correct" as const,
      outcome: "some" as const,
      awards: [{ playerId: "ana", points: 3 }],
    },
    { type: "award-decoy" as const, awards: [{ playerId: "bia", points: 1 }] },
    { type: "board-move" as const, moves: [{ playerId: "ana", from: 2, to: 5 }] },
  ],
};
test("reveal seeks the projected steps and positions rather than restarting on reconnect", () => {
  const patch = {
    phase: "reveal" as const,
    rounds: [round],
    table: ["tc-001", "tc-002"],
    deadline: 16000,
    players: [{ id: "ana", online: true, points: 5, position: 5 }],
  };
  const start = render(patch, "ana", 1000);
  assert.match(start, /data-reveal-step="0"/);
  assert.match(start, /data-position="2"/);
  assert.doesNotMatch(start, /data-voter-id/);
  const votes = render(patch, "ana", 4000);
  assert.match(votes, /data-reveal-step="1"/);
  assert.match(votes, /data-voter-id="caio"/);
  const finish = render(patch, "ana", 13000);
  assert.match(finish, /data-reveal-step="4"/);
  assert.match(finish, /data-position="5"/);
  assert.match(finish, /[+]3/);
  assert.match(finish, /[+]1/);
});
test("Taleclue lobby exposes its config and requires three online players", () => {
  const lobby = renderToStaticMarkup(
    createElement(LobbyPanel, {
      room: { ...room, game: null, members: room.members.slice(0, 2) },
      send: async () => ({ ok: true as const }),
      connected: true,
    }),
  );
  assert.match(lobby, /Meta de pontos/);
  assert.match(lobby, /Tempo das iscas/);
  assert.match(lobby, /Iniciar partida/);
  assert.match(lobby, /disabled/);
  assert.match(lobby, /Precisa de pelo menos 3 jogadores online para começar/);
  const member = renderToStaticMarkup(
    createElement(LobbyPanel, {
      room: { ...room, game: null, you: "bia" },
      send: async () => ({ ok: true as const }),
      connected: true,
    }),
  );
  assert.match(member, /Jogo escolhido: Taleclue/);
  assert.doesNotMatch(member, /role="combobox"/);
});
test("Taleclue errors preserve the other games' hint and deck messages", () => {
  assert.match(gameErrorMessage("invalid-hint", "taleclue"), /Pista inválida/);
  assert.match(gameErrorMessage("invalid-hint"), /sem números/);
  assert.match(gameErrorMessage("no-deck", "taleclue"), /cartas suficientes/);
  assert.match(gameErrorMessage("no-deck"), /playlist/);
  for (const error of ["not-enough-players", "invalid-card", "own-card", "already-acted"] as const)
    assert.notEqual(gameErrorMessage(error), "Não deu certo. Tenta de novo.");
});

test("a remounted board restores the current draft but ignores a draft from another phase", () => {
  const draft = {
    key: "1:clue",
    selected: ["tc-010"],
    clue: "Porta 42",
    pending: false,
    submitted: false,
  };
  const props = {
    room,
    events: [],
    send: async () => ({ ok: true as const }),
    connected: true,
    clock: { now: () => 1000, sync: () => {} },
    draft,
  };
  const markup = renderToStaticMarkup(createElement(TaleclueBoard, props));
  assert.match(markup, /aria-label="Carta 1"[^>]*aria-pressed="true"/);
  assert.match(markup, /value="Porta 42"/);
  const next = renderToStaticMarkup(
    createElement(TaleclueBoard, {
      ...props,
      room: { ...room, game: { type: "taleclue", view: { ...view, phase: "decoy" } } },
    }),
  );
  assert.doesNotMatch(next, /aria-pressed="true"|value="Porta 42"/);
});

function renderState(
  patch: Partial<TaleclueView>,
  options: {
    you?: string;
    role?: "player" | "spectator";
    events?: GameEvent[];
    members?: RoomView["members"];
  } = {},
) {
  const you = options.you ?? "ana";
  const members = (options.members ?? room.members).map((member) =>
    member.id === you && options.role ? { ...member, role: options.role } : member,
  );
  return renderToStaticMarkup(
    createElement(TaleclueBoard, {
      room: { ...room, you, members, game: { type: "taleclue", view: { ...view, ...patch } } },
      events: options.events ?? [],
      send: async () => ({ ok: true as const }),
      connected: true,
      clock: { now: () => 1000, sync: () => {} },
    }),
  );
}
test("a spectator never renders a hand or personal vote markers even with a broad payload", () => {
  for (const phase of ["clue", "decoy", "vote"] as const) {
    const markup = renderState(
      { phase, table: ["tc-001"], myCards: ["tc-001"], myVote: "tc-001" },
      { role: "spectator" },
    );
    assert.match(markup, /Você está acompanhando esta partida/);
    assert.doesNotMatch(
      markup,
      /Sua mão|Enviar pista|Jogar iscas|Confirmar voto|Sua carta|Seu voto|aria-pressed="true"/,
    );
    if (phase === "decoy") assert.match(markup, /Você está acompanhando esta partida/);
    if (phase === "vote") assert.match(markup, /sem enviar pistas, iscas ou votos/);
  }
});
test("a paused game shows the pause status and read-only hand without an action", () => {
  const markup = renderState({ deadline: null });
  assert.match(markup, /Tempo pausado/);
  assert.match(markup, /Sua mão/);
  assert.doesNotMatch(markup, /Enviar pista|role="timer"/);
});
test("void and automatic decoy events become discrete status messages", () => {
  const markup = renderState(
    { phase: "vote" },
    {
      events: [
        { type: "round-voided", round: 1, narratorId: "ana", reason: "no-clue" },
        { type: "decoy-played", playerId: "departed-id", auto: true },
        { type: "decoy-played", playerId: "bia", auto: false },
      ],
    },
  );
  assert.match(markup, /Rodada anulada, sem pontos/);
  assert.match(markup, /Uma isca foi jogada automaticamente por departed-id/);
  assert.doesNotMatch(markup, /automaticamente por Bia/);
  assert.match(markup, /<output/);
});
test("every end reason renders the server result without a hand, clock or active narrator", () => {
  const reasons = {
    points: "Meta de pontos alcançada",
    "deck-empty": "O baralho acabou",
    "not-enough-players": "A partida ficou com menos de 3 jogadores",
    ended: "O dono encerrou a partida",
  };
  for (const endReason of Object.keys(reasons) as (keyof typeof reasons)[]) {
    const markup = renderState({ phase: "game-over", deadline: null, endReason, winners: ["ana"] });
    assert.match(markup, new RegExp(reasons[endReason]));
    assert.doesNotMatch(
      markup,
      /Sua mão|Enviar pista|Jogar iscas|Confirmar voto|Tempo pausado|role="timer"|Próximo narrador:/,
    );
    assert.match(markup, /Outra rodada/);
    if (endReason === "ended") {
      assert.match(markup, /Partida encerrada/);
      assert.doesNotMatch(markup, /venceu|venceram/);
    } else assert.match(markup, /Ana venceu!/);
  }
  assert.doesNotMatch(
    renderState({ phase: "game-over", endReason: "points" }, { you: "bia" }),
    /Outra rodada/,
  );
});
test("a shared victory and scores use the projected winners and points", () => {
  const markup = renderState({
    phase: "game-over",
    endReason: "points",
    winners: ["bia", "ana"],
    players: [{ id: "ana", online: true, points: 33, position: 30 }],
  });
  assert.match(markup, /Empate dividido: Bia, Ana venceram!/);
  assert.match(markup, /33 pontos/);
});
test("history contains only revealed rounds and does not duplicate the current reveal", () => {
  const current = { ...round, round: 2 };
  const during = renderState({
    phase: "reveal",
    round: 2,
    rounds: [round, current],
    deadline: 16000,
  });
  assert.match(during, /Rodadas anteriores/);
  assert.equal((during.match(/aria-label="Revelação da rodada 2"/g) ?? []).length, 1);
  assert.equal((during.match(/aria-label="Revelação da rodada 1"/g) ?? []).length, 1);
  const after = renderState({
    phase: "game-over",
    rounds: [round, current],
    deadline: null,
    endReason: "ended",
  });
  assert.match(after, /Rodadas anteriores/);
  assert.match(after, /Porta 42/);
  assert.doesNotMatch(renderState({ rounds: [] }), /Rodadas anteriores/);
});
test("revealed card owners and voters remain identifiable after they leave", () => {
  const markup = renderState(
    { phase: "game-over", endReason: "ended", rounds: [round] },
    { members: [room.members[0]] },
  );
  assert.match(markup, /data-owner-id="bia"/);
  assert.match(markup, />bia</);
  assert.match(markup, /data-voter-id="caio"/);
  assert.match(markup, />caio</);
});
test("all reveal outcomes come from the projected award step, including no votes", () => {
  for (const [outcome, text] of [
    ["some", "Alguns acertaram"],
    ["all", "Todos acertaram"],
    ["none", "Ninguém acertou"],
    ["no-votes", "Sem votos nesta rodada"],
  ] as const) {
    const projected = {
      ...round,
      steps: round.steps.map((step) =>
        step.type === "award-correct" ? { ...step, outcome, awards: [] } : step,
      ),
    };
    const markup = renderState({ phase: "game-over", endReason: "ended", rounds: [projected] });
    assert.match(markup, new RegExp(text));
    assert.doesNotMatch(markup, /[+]3/);
  }
});

test("a paused mount shows the first reveal step without inventing elapsed time", () => {
  const markup = renderState({ phase: "reveal", rounds: [round], deadline: null });
  assert.match(markup, /Tempo pausado/);
  assert.match(markup, /data-reveal-step="0"/);
  assert.doesNotMatch(markup, /data-voter-id="caio"/);
  assert.doesNotMatch(markup, /role="timer"/);
});

test("phase guidance and the narrator task precede the secondary board", () => {
  const markup = render();
  assert.match(markup, /Sua vez de dar a pista/);
  assert.match(markup, /Entenda esta fase/);
  assert.ok(markup.indexOf('aria-label="Sua mão"') < markup.indexOf('aria-label="Tabuleiro"'));
});

test("each role sees approved instructions and sent-action confirmation", () => {
  assert.match(render({}, "bia"), /Depois, você escolherá duas cartas da sua mão/);
  assert.match(render({ phase: "decoy", clue: "Porta", decoyCount: 1 }, "bia"), /Escolha uma isca/);
  assert.match(
    render({ phase: "decoy", clue: "Porta", decoyCount: 2 }, "bia"),
    /Escolha duas iscas/,
  );
  assert.match(render({ phase: "decoy", acted: ["bia"] }, "bia"), /Iscas enviadas\./);
  assert.match(render({ phase: "vote" }, "bia"), /Encontre a carta do narrador/);
  assert.match(render({ phase: "vote", myVote: "tc-001" }, "bia"), /Voto enviado\./);
});

test("the countdown shows a ring and urgency only for an eligible player", () => {
  const urgent = render({ deadline: 10000 }, "ana", 1000);
  assert.match(urgent, /data-urgent="true"/);
  assert.match(urgent, /stroke-dasharray/);
  assert.match(render({ deadline: 10000 }, "bia", 1000), /data-urgent="false"/);
  assert.doesNotMatch(render({ deadline: null }), /data-urgent="true"|role="timer"/);
});
test("reveal retains contextual help without duplicating its stage heading", () => {
  const markup = render({ phase: "reveal", rounds: [round], deadline: 16000 });
  assert.match(markup, /Entenda esta fase/);
  assert.match(markup, /Veja a carta do narrador, os votos e os pontos/);
  assert.equal((markup.match(/Esta era a carta do narrador/g) ?? []).length, 1);
});

test("the clue task omits an empty table until the clue has been given", () => {
  assert.doesNotMatch(render(), /aria-label="Mesa"/);
  assert.doesNotMatch(render({}, "bia"), /aria-label="Mesa"/);
  assert.match(render({ phase: "decoy", clue: "Porta" }), /aria-label="Mesa"/);
});

test("waiting keeps its sentence stable and adds only hidden decorative motion", () => {
  const waiting = render({}, "bia");
  assert.match(waiting, /Ana está pensando na pista\./);
  assert.match(waiting, /data-waiting="true" aria-hidden="true"/);
  assert.doesNotMatch(render(), /data-waiting="true"/);
  assert.doesNotMatch(render({ phase: "vote" }, "bia"), /data-waiting="true"/);
  assert.match(render({ phase: "vote", myVote: "tc-001" }, "bia"), /data-waiting="true"/);
  assert.doesNotMatch(render({ phase: "reveal", rounds: [round] }), /data-waiting="true"/);
});

test("a geometry render uses the current server clock instead of a stale parent tick", () => {
  const markup = renderToStaticMarkup(
    createElement(TaleclueScoreboard, {
      view: {
        ...view,
        phase: "reveal",
        deadline: 5000,
        players: view.players.map((p) => ({ ...p, points: 4, position: 4 })),
      },
      members: room.members,
      moves: [{ playerId: "ana", from: 0, to: 4 }],
      elapsed: 0,
      clock: { now: () => 500, sync: () => {} },
    }),
  );
  assert.match(markup, /data-player-id="ana" data-position="1" data-moving="true"/);
  assert.match(markup, /translateX\(.*translateY\(/);
});

test("Taleclue renders an inactive individual audio control safely without a browser", () => {
  assert.match(
    render(),
    /<button[^>]*data-taleclue-sound-control="true"[^>]*aria-pressed="false"[^>]*>[\s\S]*?Ativar som[\s\S]*?<\/button>/,
  );
});

test("a paused pawn preserves the fraction between houses without scheduling more movement", () => {
  const markup = renderToStaticMarkup(
    createElement(TaleclueScoreboard, {
      view: { ...view, phase: "reveal", deadline: null },
      members: room.members,
      moves: [{ playerId: "ana", from: 0, to: 2 }],
      elapsed: 10200,
    }),
  );
  const pawn = markup.match(
    /data-player-id="ana" data-position="0" data-moving="false"[^>]*translateX\(([\d.]+)px\)/,
  );
  assert.ok(pawn);
  assert.ok(Math.abs(Number(pawn[1]) - 68) < 0.000001);
});

test("the board states its target and explains its scrollable trail", () => {
  const markup = renderToStaticMarkup(
    createElement(TaleclueScoreboard, {
      view: { ...view, config: { ...view.config, targetPoints: 50 } },
      members: room.members,
    }),
  );
  assert.match(markup, /Meta: 50 pontos/);
  assert.match(markup, /Role para acompanhar a trilha\./);
});
test("decoy selection and submission precede the forming table", () => {
  const markup = render({ phase: "decoy", clue: "Sonho" }, "bia");
  assert.ok(markup.indexOf('aria-label="Sua mão"') < markup.indexOf('aria-label="Mesa"'));
  assert.ok(markup.indexOf("Jogar iscas") < markup.indexOf('aria-label="Mesa"'));
});
test("vote confirmation precedes the inactive hand", () => {
  const markup = render({ phase: "vote", clue: "Sonho", table: ["tc-099"] }, "bia");
  assert.ok(markup.indexOf("Confirmar voto") < markup.indexOf('aria-label="Sua mão"'));
});
