import assert from "node:assert/strict";
import { test } from "node:test";
import { type Ack, type RoomStatePayload, SOCKET_EVENTS, type WhoamiView } from "@resenhark/shared";
import type { Socket } from "socket.io-client";
import {
  type TestServer,
  type TestSession,
  connectClient,
  createRoomVia,
  joinRoomVia,
  startTestServer,
  stateWhere,
} from "../../test/helpers.js";

const emit = (socket: Socket, event: string, ...payload: unknown[]): Promise<Ack> =>
  socket.timeout(2000).emitWithAck(event, ...payload);
const act = (socket: Socket, action: object) => emit(socket, "game:action", action);
const ok = { ok: true };

async function room(t: { after: (fn: () => void | Promise<void>) => void }, count: number) {
  const app: TestServer = await startTestServer();
  t.after(() => app.close());
  const owner = await createRoomVia(app, "P0");
  const sessions: TestSession[] = [owner];
  for (let i = 1; i < count; i++) sessions.push(await joinRoomVia(app, owner.code, `P${i}`));
  const clients: Socket[] = [];
  for (const s of sessions) clients.push(await connectClient(app.url, s.sessionToken));
  t.after(() => {
    for (const c of clients) c.close();
  });
  await stateWhere(clients[0], (s) => s.room.members.every((m) => m.online));
  return { app, sessions, clients, owner: clients[0] };
}

const wh = (s: RoomStatePayload): WhoamiView | undefined =>
  s.room.game?.type === "whoami" ? s.room.game.view : undefined;

const phase = (clients: Socket[], name: WhoamiView["phase"]) =>
  Promise.all(clients.map((c) => stateWhere(c, (s) => wh(s)?.phase === name)));

async function start(clients: Socket[], config = { minutes: 3, rounds: 1 }) {
  assert.deepEqual(await emit(clients[0], "lobby:select-game", { game: "whoami" }), ok);
  assert.deepEqual(await emit(clients[0], "lobby:configure-whoami", config), ok);
  assert.deepEqual(await emit(clients[0], "game:start"), ok);
  return phase(clients, "writing");
}

const word = (i: number) => `segredo-do-p${i}`;

async function openRound(app: TestServer, clients: Socket[]) {
  for (const [i, c] of clients.entries())
    assert.deepEqual(await act(c, { type: "write-word", word: word(i) }), ok);
  await phase(clients, "countdown");
  app.clock.set(app.clock.now() + 3000);
  await app.hub.runDueTimers();
  return phase(clients, "guessing");
}

test("only the owner configures whoami, with valid input, and not while a game runs", async (t) => {
  const { clients, owner } = await room(t, 2);
  const config = { minutes: 7, rounds: 3 };
  assert.deepEqual(await emit(clients[1], "lobby:configure-whoami", config), {
    ok: false,
    error: "not-owner",
  });
  assert.deepEqual(await emit(owner, "lobby:configure-whoami", { minutes: 4, rounds: 1 }), {
    ok: false,
    error: "invalid-input",
  });
  await start(clients);
  assert.deepEqual(await emit(owner, "lobby:configure-whoami", config), {
    ok: false,
    error: "game-running",
  });
});

test("starting whoami alone is not-enough-players", async (t) => {
  const { owner } = await room(t, 1);
  assert.deepEqual(await emit(owner, "lobby:select-game", { game: "whoami" }), ok);
  assert.deepEqual(await emit(owner, "game:start"), { ok: false, error: "not-enough-players" });
});

test("the 13th member watches", async (t) => {
  const { clients, sessions } = await room(t, 13);
  const states = await start(clients);
  const ids = wh(states[12])?.players.map((p) => p.id);
  assert.deepEqual(
    ids,
    sessions.slice(0, 12).map((s) => s.memberId),
  );
  assert.deepEqual(await act(clients[12], { type: "write-word", word: "x" }), {
    ok: false,
    error: "not-a-player",
  });
});

test("only the owner starts without who is missing, once there are 2 words", async (t) => {
  const { clients, owner } = await room(t, 3);
  await start(clients);
  await act(owner, { type: "write-word", word: "a" });
  assert.deepEqual(await emit(owner, "game:start-round"), {
    ok: false,
    error: "not-enough-players",
  });
  await act(clients[1], { type: "write-word", word: "b" });
  assert.deepEqual(await emit(clients[1], "game:start-round"), { ok: false, error: "not-owner" });
  // The engine's own action cannot be smuggled in through a player's intent.
  assert.deepEqual(await act(clients[1], { type: "start-round" }), {
    ok: false,
    error: "invalid-input",
  });
  assert.deepEqual(await emit(owner, "game:start-round"), ok);
  await phase(clients, "countdown");
});

test("start-round is refused when the running game is another one", async (t) => {
  const { owner } = await room(t, 2);
  assert.deepEqual(await emit(owner, "game:start-round"), { ok: false, error: "no-game" });
  await emit(owner, "lobby:select-game", { game: "huehint" });
  assert.deepEqual(await emit(owner, "game:start"), ok);
  assert.deepEqual(await emit(owner, "game:start-round"), { ok: false, error: "wrong-phase" });
});

test("no packet ever carries a player's own word before they solve it", async (t) => {
  const { app, clients, sessions } = await room(t, 3);
  const packets: string[][] = clients.map(() => []);
  for (const [i, c] of clients.entries())
    c.on(SOCKET_EVENTS.state, (s: RoomStatePayload) =>
      packets[i].push(JSON.stringify([s.room.game, s.events])),
    );
  await start(clients);
  const states = await openRound(app, clients);
  // Every action that rebroadcasts the round, so each of its packets is checked too.
  for (const c of clients) {
    assert.deepEqual(await act(c, { type: "guess", text: "nada a ver" }), ok);
    assert.deepEqual(await act(c, { type: "ask", text: "É homem?" }), ok);
  }
  const { questions } = wh(
    await stateWhere(clients[0], (s) => wh(s)?.questions.length === 3),
  ) as WhoamiView;
  for (const [i, c] of clients.entries()) {
    const q = questions.find((x) => x.askerId === sessions[(i + 1) % 3].memberId);
    assert.deepEqual(
      await act(c, {
        type: "answer",
        questionId: q?.id,
        answer: { kind: "tip", text: "está na TV" },
      }),
      ok,
    );
  }
  await Promise.all(
    clients.map((c) => stateWhere(c, (s) => wh(s)?.questions.every((q) => q.tips.length) === true)),
  );
  for (const [i, session] of sessions.entries()) {
    // Another client's view says which word is this player's.
    const seen = wh(states[(i + 1) % 3])?.players.find((p) => p.id === session.memberId);
    assert.ok(seen?.word);
    assert.ok(packets[i].length > 0);
    for (const packet of packets[i]) assert.equal(packet.includes(seen.word), false);
  }
});

test("a game runs through the sockets to the podium and back to the lobby", async (t) => {
  const { app, clients, sessions, owner } = await room(t, 2);
  await start(clients);
  await openRound(app, clients);
  app.clock.set(app.clock.now() + 10_000);
  // With 2 players each one guesses the other's word.
  assert.deepEqual(await act(clients[0], { type: "guess", text: word(1) }), ok);
  app.clock.set(app.clock.now() + 10_000);
  assert.deepEqual(await act(clients[1], { type: "guess", text: word(0) }), ok);
  await phase(clients, "reveal");
  app.clock.set(app.clock.now() + 15_000);
  await app.hub.runDueTimers();
  const [over] = await phase(clients, "game-over");
  assert.deepEqual(wh(over)?.winners, [sessions[0].memberId]);
  assert.deepEqual(
    wh(over)?.ranking.map((r) => r.totalMs),
    [10_000, 20_000],
  );
  assert.deepEqual(await emit(owner, "game:reset"), ok);
  await stateWhere(clients[1], (s) => s.room.game === null);
});

test("who drops and comes back finds the same round and clock", async (t) => {
  const { app, clients, sessions } = await room(t, 3);
  await start(clients);
  const [before] = await openRound(app, clients);
  clients[1].close();
  const offline = (on: boolean) => (s: RoomStatePayload) =>
    wh(s)?.players.find((p) => p.id === sessions[1].memberId)?.online === on;
  await stateWhere(clients[0], offline(false));
  app.clock.set(app.clock.now() + 60_000);
  const back = await connectClient(app.url, sessions[1].sessionToken);
  t.after(() => void back.close());
  const state = await stateWhere(back, offline(true));
  assert.equal(wh(state)?.phase, "guessing");
  assert.equal(wh(state)?.deadline, wh(before)?.deadline);
});

test("leaving mid-round keeps the word in play, and the last one standing ends the game", async (t) => {
  const { app, clients, sessions } = await room(t, 3);
  await start(clients);
  const states = await openRound(app, clients);
  const mine = wh(states[1])?.players.find((p) => p.id === sessions[0].memberId);
  const author = sessions.findIndex((s) => s.memberId === mine?.authorId);
  assert.deepEqual(await emit(clients[author], "room:leave"), ok);
  assert.deepEqual(await act(clients[0], { type: "guess", text: mine?.word }), ok);
  const other = 3 - author;
  assert.deepEqual(await emit(clients[other], "room:leave"), ok);
  const over = await stateWhere(clients[0], (s) => wh(s)?.phase === "game-over");
  assert.equal(wh(over)?.endReason, "not-enough-players");
});

test("spotlight: only the owner skips a turn, and only while one is open", async (t) => {
  const { app, clients } = await room(t, 3);
  assert.deepEqual(
    await emit(clients[0], "lobby:configure-whoami", { mode: "spotlight", minutes: 7, rounds: 1 }),
    { ok: false, error: "invalid-input" },
  );
  assert.deepEqual(await emit(clients[0], "game:skip-turn"), { ok: false, error: "no-game" });
  await start(clients, { mode: "spotlight", minutes: 2, rounds: 1 } as never);
  const states = await openRound(app, clients);
  const view = wh(states[0]) as WhoamiView;
  assert.equal(view.config.mode, "spotlight");
  assert.equal(view.focus, view.turns[0]);
  assert.deepEqual(await emit(clients[1], "game:skip-turn"), { ok: false, error: "not-owner" });
  // The engine's own action cannot be smuggled in through a player's intent.
  assert.deepEqual(await act(clients[1], { type: "skip-turn" }), {
    ok: false,
    error: "invalid-input",
  });
  assert.deepEqual(await emit(clients[0], "game:skip-turn"), ok);
  await phase(clients, "turn-reveal");
  assert.deepEqual(await emit(clients[0], "game:skip-turn"), { ok: false, error: "wrong-phase" });
});
