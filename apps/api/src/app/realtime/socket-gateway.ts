import {
  type Ack,
  SOCKET_EVENTS,
  TALECLUE_CARDS,
  TALECLUE_MIN_PLAYERS,
  WHOAMI_MAX_PLAYERS,
  WHOAMI_MIN_PLAYERS,
  decadesInputSchema,
  genresInputSchema,
  hitlineConfigSchema,
  huehintConfigSchema,
  selectGameInputSchema,
  sourceInputSchema,
  taleclueConfigSchema,
  whoamiConfigSchema,
} from "@resenhark/shared";
import type { Server } from "socket.io";
import { validateMessage } from "../domain/room/chat.js";
import { RateLimiter } from "../domain/room/rate-limiter.js";
import {
  type Room,
  foldColors,
  foldPlayed,
  foldTaleclueUsed,
  isOnline,
  kick,
  leave,
  playablePool,
  playedKey,
  sourceCards,
} from "../domain/room/room.js";
import type { CatalogCard } from "../games/hitline/catalog.js";
import { create } from "../games/hitline/engine.js";
import { deckSize, drawBalanced, inDecades } from "../games/hitline/pool.js";
import { create as createHuehint } from "../games/huehint/engine.js";
import { applyGame, isGamePlayer, isRunning, parseIntent } from "../games/registry.js";
import { SYSTEM_ACTOR } from "../games/system.js";
import { pickDeck } from "../games/taleclue/deck.js";
import { create as createTaleclue } from "../games/taleclue/engine.js";
import { create as createWhoami } from "../games/whoami/engine.js";
import type { PlaylistSource } from "../gateways/ports/playlist-source.js";
import type { RoomStore } from "../repositories/room-store.js";
import { type MutationResult, type RoomHub, socketRoom } from "./room-hub.js";

type SocketData = { code: string; memberId: string };

export function registerSocketGateway(
  io: Server,
  deps: {
    store: RoomStore;
    hub: RoomHub;
    playlists: PlaylistSource;
    catalog: CatalogCard[];
    now: () => number;
    rng: () => number;
    newId: () => string;
    onError: (err: unknown) => void;
  },
): void {
  const { store, hub, playlists, catalog, now, rng, newId, onError } = deps;
  const ctx = () => ({ now: now(), rng, newId });
  const running = (room: Room) => isRunning(room.game);
  const chatLimiter = new RateLimiter(5, 5000);

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.sessionToken;
    try {
      const session = typeof token === "string" ? await store.resolveSession(token) : null;
      if (!session) return next(new Error("invalid-session"));
      socket.data = { code: session.code, memberId: session.memberId } satisfies SocketData;
      next();
    } catch (err) {
      onError(err);
      next(new Error("internal-error"));
    }
  });

  const adjustConnections =
    (memberId: string, delta: 1 | -1) =>
    (room: Room): MutationResult => {
      if (!room.members.some((m) => m.id === memberId)) {
        return { ok: false, error: "invalid-session" };
      }
      const system: string[] = [];
      const before = room.members.find((m) => m.id === memberId);
      const next = Math.max(0, (before?.connections ?? 0) + delta);
      const flipped = (before?.connections ?? 0) > 0 !== next > 0;
      const withPresence = flipped ? setPresence(room, memberId, next > 0) : { room, events: [] };
      return {
        ok: true,
        events: withPresence.events,
        room: {
          ...withPresence.room,
          members: withPresence.room.members.map((member) => {
            if (member.id !== memberId) return member;
            const connections = Math.max(0, member.connections + delta);
            const greet = delta === 1 && !member.greeted;
            if (greet) system.push(`${member.name} entrou`);
            return {
              ...member,
              connections,
              offlineSince: connections === 0 ? now() : null,
              greeted: member.greeted || greet,
            };
          }),
        },
        system,
      };
    };

  /** Mirrors a member's presence into the running game, when they are a player. */
  const setPresence = (room: Room, memberId: string, online: boolean) => {
    const game = room.game;
    if (!isRunning(game) || !isGamePlayer(game, memberId)) return { room, events: [] };
    const result = applyGame(game, memberId, { type: "set-online", online }, ctx());
    if (!result.ok) return { room, events: [] };
    return { room: { ...room, game: result.game }, events: result.events };
  };

  /** A kicked or departed player leaves the running game; the turn passes if it was theirs. */
  const removeFromGame = (room: Room, memberId: string) => {
    const game = room.game;
    if (!isRunning(game) || !isGamePlayer(game, memberId)) return { room, events: [] };
    const result = applyGame(game, SYSTEM_ACTOR, { type: "remove", playerId: memberId }, ctx());
    if (!result.ok) return { room, events: [] };
    return {
      room: {
        ...room,
        game: { ...result.game, playerIds: game.playerIds.filter((id) => id !== memberId) },
      },
      events: result.events,
    };
  };

  /** Online members by join order, up to `max`; the rest watch. */
  const seatPlayers = (room: Room, max: number) =>
    room.members
      .filter(isOnline)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .slice(0, max)
      .map((m) => m.id);

  /** Huehint needs no deck: one online member plays solo, two or more play as a group. */
  const startHuehint = (room: Room): MutationResult => {
    // A finished Hitline game's songs still count as played.
    const folded = foldPlayed(room);
    const playerIds = seatPlayers(folded, folded.lobby.huehintConfig.maxPlayers);
    const started = createHuehint(
      folded.lobby.huehintConfig,
      playerIds,
      ctx(),
      folded.lobby.colors ?? [],
    );
    const remembered = foldColors(
      folded,
      started.state.schedule.map((round) => round.color),
    );
    return {
      ok: true,
      room: { ...remembered, game: { type: "huehint", state: started.state, playerIds } },
      events: started.events,
      system: ["Partida de Huehint começou"],
    };
  };

  /**
   * Taleclue needs 3 online. The deck is the cards the room has not dealt yet; when those cannot fill
   * the hands, the room's memory resets and the whole deck plays.
   */
  const startTaleclue = (room: Room): MutationResult => {
    const folded = foldTaleclueUsed(foldPlayed(room));
    const { taleclueConfig } = folded.lobby;
    const playerIds = seatPlayers(folded, taleclueConfig.maxPlayers);
    if (playerIds.length < TALECLUE_MIN_PLAYERS) return { ok: false, error: "not-enough-players" };
    const deck = pickDeck(
      TALECLUE_CARDS.map((card) => card.id),
      folded.lobby.taleclueUsed ?? [],
      playerIds.length,
    );
    if (!deck.ok) return { ok: false, error: "no-deck" };
    const started = createTaleclue(taleclueConfig, playerIds, deck.pool, ctx(), deck.priority);
    return {
      ok: true,
      room: {
        ...folded,
        lobby: { ...folded.lobby, taleclueUsed: deck.used },
        game: { type: "taleclue", state: started.state, playerIds },
      },
      events: started.events,
      system: ["Partida de Taleclue começou"],
    };
  };

  /** Whoami needs 2 online and no deck: the players write the words. */
  const startWhoami = (room: Room): MutationResult => {
    const folded = foldPlayed(room);
    const playerIds = seatPlayers(folded, WHOAMI_MAX_PLAYERS);
    if (playerIds.length < WHOAMI_MIN_PLAYERS) return { ok: false, error: "not-enough-players" };
    const started = createWhoami(folded.lobby.whoamiConfig, playerIds);
    return {
      ok: true,
      room: { ...folded, game: { type: "whoami", state: started.state, playerIds } },
      events: started.events,
      system: ["Partida de $sudo whoami começou"],
    };
  };

  /** Revokes the member's sessions and drops their sockets, telling them first if `event` is given. */
  const dropMember = async (code: string, targetId: string, event?: string) => {
    await store.revokeMemberSessions(code, targetId);
    for (const s of await io.in(socketRoom(code)).fetchSockets()) {
      if (s.data.memberId !== targetId) continue;
      if (event) s.emit(event);
      s.disconnect(true);
    }
  };

  io.on("connection", (socket) => {
    const { code, memberId } = socket.data as SocketData;
    // Join before the mutation so the first broadcast already reaches this socket.
    const connected: Promise<Ack> = (async () => {
      await socket.join(socketRoom(code));
      return hub.mutate(code, adjustConnections(memberId, 1));
    })().catch((err): Ack => {
      onError(err);
      return { ok: false, error: "invalid-session" };
    });

    // Joined before this read, so a message sent meanwhile may also arrive live: clients dedupe by id.
    void connected
      .then(async (ack) => {
        if (!ack.ok) return socket.disconnect(true);
        socket.emit(SOCKET_EVENTS.chatHistory, await store.chatHistory(code));
      })
      .catch(onError);

    socket.on("chat:send", async (payload: unknown, ack?: (result: Ack) => void) => {
      const reply = (result: Ack) => typeof ack === "function" && ack(result);
      try {
        const parsed = validateMessage((payload as { text?: unknown } | null)?.text);
        if (!parsed.ok) return reply(parsed);
        if (!chatLimiter.allow(memberId, now())) return reply({ ok: false, error: "rate-limited" });
        const member = (await store.load(code))?.members.find((m) => m.id === memberId);
        if (!member) return reply({ ok: false, error: "invalid-session" });
        const message = {
          id: newId(),
          kind: "user",
          memberId,
          name: member.name,
          avatar: member.avatar,
          text: parsed.text,
          at: now(),
        } as const;
        await store.appendChat(code, message);
        io.to(socketRoom(code)).emit(SOCKET_EVENTS.chatMessage, message);
        // Commit boundary: stored and delivered, so a failed TTL renewal is logged, not acked as an error.
        await store.touch(code).catch(onError);
        reply({ ok: true });
      } catch (err) {
        onError(err);
        reply({ ok: false, error: "server-error" });
      }
    });

    // The ack goes out before `after` runs, so a disconnect cannot swallow it.
    const intent =
      (handler: (payload: unknown) => Promise<{ ack: Ack; after?: () => Promise<void> }>) =>
      async (...args: unknown[]) => {
        // A payload-less emit puts the ack callback first.
        const last = args[args.length - 1];
        const ack = typeof last === "function" ? (last as (result: Ack) => void) : undefined;
        const payload = typeof args[0] === "function" ? undefined : args[0];
        const reply = (result: Ack) => ack?.(result);
        try {
          const outcome = await handler(payload);
          reply(outcome.ack);
          await outcome.after?.();
        } catch (err) {
          onError(err);
          reply({ ok: false, error: "server-error" });
        }
      };

    socket.on(
      "room:kick",
      intent(async (payload) => {
        const targetId = (payload as { targetId?: unknown } | null)?.targetId;
        if (typeof targetId !== "string") return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          const result = kick(room, memberId, targetId);
          if (!result.ok) return result;
          const name = room.members.find((m) => m.id === targetId)?.name;
          const removed = removeFromGame(result.room, targetId);
          return { ...removed, ok: true, system: [`${name} foi removido da sala`] };
        });
        return {
          ack,
          after: ack.ok ? () => dropMember(code, targetId, SOCKET_EVENTS.kicked) : undefined,
        };
      }),
    );

    socket.on(
      "room:leave",
      intent(async () => {
        const ack = await hub.mutate(code, (room) => {
          const leaver = room.members.find((m) => m.id === memberId);
          if (!leaver) return { ok: false, error: "invalid-session" };
          const left = leave(room, memberId);
          const system = [`${leaver.name} saiu`];
          const heir = left.members.find((m) => m.id === left.ownerId);
          if (left.ownerId !== room.ownerId && heir) {
            system.push(`${heir.name} agora é o dono da sala`);
          }
          const removed = removeFromGame(left, memberId);
          return { ok: true, ...removed, system };
        });
        return { ack, after: ack.ok ? () => dropMember(code, memberId) : undefined };
      }),
    );

    const notOwner = (room: Room) => room.ownerId !== memberId;

    socket.on(
      "lobby:configure",
      intent(async (payload) => {
        const parsed = hitlineConfigSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          return { ok: true, room: { ...room, lobby: { ...room.lobby, config: parsed.data } } };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:select-game",
      intent(async (payload) => {
        const parsed = selectGameInputSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          return {
            ok: true,
            room: { ...room, lobby: { ...room.lobby, game: parsed.data.game } },
          };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:configure-huehint",
      intent(async (payload) => {
        const parsed = huehintConfigSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          return {
            ok: true,
            room: { ...room, lobby: { ...room.lobby, huehintConfig: parsed.data } },
          };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:configure-taleclue",
      intent(async (payload) => {
        const parsed = taleclueConfigSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          return {
            ok: true,
            room: { ...room, lobby: { ...room.lobby, taleclueConfig: parsed.data } },
          };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:configure-whoami",
      intent(async (payload) => {
        const parsed = whoamiConfigSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          return {
            ok: true,
            room: { ...room, lobby: { ...room.lobby, whoamiConfig: parsed.data } },
          };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:import",
      intent(async (payload) => {
        const link = (payload as { link?: unknown } | null)?.link;
        if (typeof link !== "string" || link.length === 0 || link.length > 500) {
          return { ack: { ok: false, error: "invalid-input" } };
        }
        // Cheap owner check first, so only the owner can trigger an outbound call.
        const current = await store.load(code);
        if (!current) return { ack: { ok: false, error: "room-not-found" } };
        if (notOwner(current)) return { ack: { ok: false, error: "not-owner" } };
        // Network call stays outside the room queue.
        const loaded = await playlists.load(link);
        if (!loaded.ok) return { ack: { ok: false, error: loaded.error } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          // A new playlist starts a fresh played-set; a finished game's cards belong to the old deck.
          // Taleclue has its own deck, so what it dealt stays in the room's memory.
          const kept = foldTaleclueUsed(room);
          return {
            ok: true,
            room: {
              ...kept,
              game: null,
              lobby: { ...kept.lobby, source: "playlist", deck: loaded.playlist, played: [] },
            },
          };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:use-default-deck",
      intent(async () => {
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          // Same as an import: a new deck starts a fresh played-set and drops the finished game.
          const kept = foldTaleclueUsed(room);
          return {
            ok: true,
            room: {
              ...kept,
              game: null,
              lobby: { ...kept.lobby, source: "galera", deck: null, played: [] },
            },
          };
        });
        return { ack };
      }),
    );

    // Genre votes, the owner's list, decades and source only change in the lobby, never mid-game.
    const unique = (ids: number[]) => [...new Set(ids)];

    socket.on(
      "lobby:vote-genres",
      intent(async (payload) => {
        const parsed = genresInputSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (running(room)) return { ok: false, error: "game-running" };
          const genreVotes = { ...room.lobby.genreVotes, [memberId]: unique(parsed.data.genres) };
          return { ok: true, room: { ...room, lobby: { ...room.lobby, genreVotes } } };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:set-genres",
      intent(async (payload) => {
        const parsed = genresInputSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          const ownerGenres = unique(parsed.data.genres);
          return { ok: true, room: { ...room, lobby: { ...room.lobby, ownerGenres } } };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:follow-votes",
      intent(async () => {
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          return { ok: true, room: { ...room, lobby: { ...room.lobby, ownerGenres: null } } };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:set-decades",
      intent(async (payload) => {
        const parsed = decadesInputSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          const decades = [...new Set(parsed.data.decades)];
          return { ok: true, room: { ...room, lobby: { ...room.lobby, decades } } };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:set-source",
      intent(async (payload) => {
        const parsed = sourceInputSchema.safeParse(payload);
        if (!parsed.success) return { ack: { ok: false, error: "invalid-input" } };
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          if (room.lobby.source === parsed.data.source) return { ok: true, room };
          // A new source starts a fresh played-set and drops the finished game, like an import.
          const kept = foldTaleclueUsed(room);
          return {
            ok: true,
            room: {
              ...kept,
              game: null,
              lobby: { ...kept.lobby, source: parsed.data.source, deck: null, played: [] },
            },
          };
        });
        return { ack };
      }),
    );

    socket.on(
      "lobby:reset-played",
      intent(async () => {
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (running(room)) return { ok: false, error: "game-running" };
          return { ok: true, room: { ...room, lobby: { ...room.lobby, played: [] } } };
        });
        return { ack };
      }),
    );

    socket.on(
      "game:start",
      intent(async () => {
        const ack = await hub.mutate(code, (current) => {
          if (notOwner(current)) return { ok: false, error: "not-owner" };
          if (running(current)) return { ok: false, error: "game-running" };
          // Whatever starts next replaces the finished game, so Taleclue's dealt cards are kept first.
          const folded = foldTaleclueUsed(current);
          if (folded.lobby.game === "huehint") return startHuehint(folded);
          if (folded.lobby.game === "taleclue") return startTaleclue(folded);
          if (folded.lobby.game === "whoami") return startWhoami(folded);
          // A finished game's songs count as played even when the owner skips "Outra rodada".
          const room = foldPlayed(folded);
          const pool = playablePool(room, catalog);
          const playerIds = seatPlayers(room, room.lobby.config.maxPlayers);
          // Each player takes a card and at least one must remain to draw.
          if (pool.length <= playerIds.length) {
            // "Exhausted" is for songs used up by earlier rounds; a filter that leaves too few is "empty".
            const unfiltered = inDecades(sourceCards(room, catalog).cards, room.lobby.decades);
            const exhausted = unfiltered.length > playerIds.length;
            return { ok: false, error: exhausted ? "playlist-exhausted" : "playlist-empty" };
          }
          // A genre game draws a bounded, evenly split deck; other sources play their whole pool.
          const { genres } = sourceCards(room, catalog);
          const deck = genres
            ? drawBalanced(
                pool as CatalogCard[],
                genres,
                deckSize(playerIds.length, room.lobby.config.targetCards),
                rng,
              )
            : pool;
          const started = create(room.lobby.config, playerIds, deck, ctx());
          const startKeys = deck.map(playedKey);
          return {
            ok: true,
            room: {
              ...room,
              game: { type: "hitline", state: started.state, playerIds, startKeys },
            },
            events: started.events,
            system: ["Partida de Hitline começou"],
          };
        });
        return { ack };
      }),
    );

    // Whoami only: the engine does not know who owns the room, so ownership is checked here.
    for (const action of ["start-round", "skip-turn"] as const)
      socket.on(
        `game:${action}`,
        intent(async () => {
          const ack = await hub.mutate(code, (room) => {
            if (notOwner(room)) return { ok: false, error: "not-owner" };
            const game = room.game;
            if (!isRunning(game)) return { ok: false, error: "no-game" };
            if (game.type !== "whoami") return { ok: false, error: "wrong-phase" };
            const result = applyGame(game, SYSTEM_ACTOR, { type: action }, ctx());
            if (!result.ok) return result;
            return { ok: true, room: { ...room, game: result.game }, events: result.events };
          });
          return { ack };
        }),
      );

    socket.on(
      "game:end",
      intent(async () => {
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          const game = room.game;
          if (!isRunning(game)) return { ok: false, error: "no-game" };
          const result = applyGame(game, SYSTEM_ACTOR, { type: "end" }, ctx());
          if (!result.ok) return result;
          return { ok: true, room: { ...room, game: result.game }, events: result.events };
        });
        return { ack };
      }),
    );

    socket.on(
      "game:reset",
      intent(async () => {
        const ack = await hub.mutate(code, (room) => {
          if (notOwner(room)) return { ok: false, error: "not-owner" };
          if (!room.game || running(room)) return { ok: false, error: "no-game" };
          return { ok: true, room: { ...foldTaleclueUsed(foldPlayed(room)), game: null } };
        });
        return { ack };
      }),
    );

    socket.on(
      "game:action",
      intent(async (payload) => {
        const ack = await hub.mutate(code, (room) => {
          const game = room.game;
          if (!game) return { ok: false, error: "no-game" };
          // Validated against the active game's intents, which only the loaded room knows.
          const parsed = parseIntent(game, payload);
          if (!parsed.ok) return { ok: false, error: "invalid-input" };
          const result = applyGame(game, memberId, parsed.action, ctx());
          if (!result.ok) return result;
          return { ok: true, room: { ...room, game: result.game }, events: result.events };
        });
        return { ack };
      }),
    );

    socket.on("disconnect", async () => {
      if (!(await connected).ok) return;
      await hub.mutate(code, adjustConnections(memberId, -1)).catch(onError);
    });
  });
}
