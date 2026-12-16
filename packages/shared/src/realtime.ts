import { z } from "zod";
import type { Decade, HitlineSource } from "./hitline-catalog.js";
import type { HitlineConfig, HitlineEvent, HitlineView } from "./hitline.js";
import type { HuehintConfig, HuehintEvent, HuehintView } from "./huehint.js";
import type { Avatar } from "./room.js";
import type { TaleclueConfig, TaleclueEvent, TaleclueView } from "./taleclue.js";
import type { WhoamiConfig, WhoamiEvent, WhoamiView } from "./whoami.js";

export const GAME_TYPES = ["hitline", "huehint", "taleclue", "whoami"] as const;
export type GameType = (typeof GAME_TYPES)[number];
export const selectGameInputSchema = z.object({ game: z.enum(GAME_TYPES) });

export type ErrorCode =
  | "invalid-session"
  | "room-not-found"
  | "name-taken"
  | "room-full"
  | "not-owner"
  | "invalid-target"
  | "rate-limited"
  | "invalid-message"
  | "invalid-input"
  | "spotify-disconnected"
  | "playlist-invalid-link"
  | "playlist-no-access"
  | "playlist-empty"
  | "playlist-exhausted"
  | "no-deck"
  | "game-running"
  | "no-game"
  | "not-your-turn"
  | "wrong-phase"
  | "insufficient-tokens"
  | "already-bought"
  | "slot-taken"
  | "invalid-slot"
  | "already-decided"
  | "not-a-player"
  | "invalid-hint"
  | "already-guessed"
  | "not-enough-players"
  | "invalid-card"
  | "own-card"
  | "already-acted"
  | "no-word"
  | "cooldown"
  | "not-author"
  | "word-leak"
  | "server-error"
  // Client-side only: an emit that got no ack in time.
  | "timeout";

export type Ack = { ok: true } | { ok: false; error: ErrorCode };

export type MemberView = {
  id: string;
  name: string;
  avatar: Avatar;
  online: boolean;
  isOwner: boolean;
  role: "player" | "spectator" | "member";
};

export type LobbyView = {
  /** The game `game:start` starts. */
  selectedGame: GameType;
  /** Hitline config (kept under this name for compatibility). */
  config: HitlineConfig;
  huehintConfig: HuehintConfig;
  taleclueConfig: TaleclueConfig;
  whoamiConfig: WhoamiConfig;
  /** The deck in use: the genre catalog, the built-in "Baralho da galera" or the owner's imported playlist. */
  playlist: { source: "default" | "playlist"; name: string; count: number };
  /** Songs not yet played in this room; below `count` once rounds were played. */
  remaining: number;
  /** True when the playlist is likely too short for the players and target. */
  smallPlaylist: boolean;
  /** Where Hitline songs come from. */
  source: HitlineSource;
  /** Every genre of the catalog: votes of the members present, whether the list has it, songs left. */
  genres: { id: number; name: string; votes: number; selected: boolean; available: number }[];
  /** Genres the viewer voted for. */
  myGenres: number[];
  /** `manual` once the owner edited the list; `votes` while it follows the members' votes. */
  genreMode: "votes" | "manual";
  decades: { id: Decade; label: string; selected: boolean; available: number }[];
  /** Songs the next game can still draw after the source, decade and played filters. */
  available: number;
  /** True when the genre source has no genre in the list, so the game plays the Baralho da galera. */
  galeraFallback: boolean;
};
export type GameView =
  | { type: "hitline"; view: HitlineView }
  | { type: "huehint"; view: HuehintView }
  | { type: "taleclue"; view: TaleclueView }
  | { type: "whoami"; view: WhoamiView };
export type GameEvent = HitlineEvent | HuehintEvent | TaleclueEvent | WhoamiEvent;

export const CHAT_MAX_LENGTH = 500;
export const CHAT_HISTORY = 200;

export type ChatMessage =
  | {
      id: string;
      kind: "user";
      memberId: string;
      name: string;
      avatar: Avatar;
      text: string;
      at: number;
    }
  | { id: string; kind: "system"; text: string; at: number };

export type RoomView = {
  code: string;
  you: string;
  ownerId: string;
  members: MemberView[];
  lobby: LobbyView;
  game: GameView | null;
  serverNow: number;
};

export type RoomStatePayload = { room: RoomView; events: GameEvent[] };

export const SOCKET_EVENTS = {
  state: "room:state",
  chatHistory: "chat:history",
  chatMessage: "chat:message",
  kicked: "room:kicked",
} as const;
