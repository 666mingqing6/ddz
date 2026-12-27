/**
 * Shared contract between Worker (Durable Object) and Web client.
 * Single source of truth for game protocol types.
 * See docs/PROTOCOL.md for the wire format and docs/RULES.md for gameplay rules.
 */

export type Suit = "S" | "H" | "C" | "D" | "J";

export interface Card {
  /** Unique id, e.g. "S14-0" (A♠ deck 0) or "J17-0" (big joker deck 0). */
  id: string;
  /** 3..15 for 3..2, 16 = small joker, 17 = big joker. */
  rank: number;
  suit: Suit;
}

export type ComboType =
  | "single"
  | "pair"
  | "trio"
  | "trio1"
  | "trio2"
  | "straight"
  | "pairStraight"
  | "plane"
  | "plane1"
  | "plane2"
  | "four2"
  | "four2pair"
  | "bomb"
  | "rocket"
  | "kingbomb";

export interface Combo {
  type: ComboType;
  /** Highest rank of the combo (for chains: last rank; for rocket/kingbomb: 17). */
  rank: number;
  /** Chain length (number of consecutive ranks); 1 for non-chains. */
  len: number;
  /** Total number of cards in the combo. */
  size: number;
}

export type Role = "landlord" | "farmer";
export type Phase = "waiting" | "bidding" | "playing" | "settled";

export interface GameSettings {
  players: 2 | 3 | 4;
  baseScore: number;
  turnSeconds: number;
  botFill: boolean;
  allowSpectator: boolean;
}

export interface Variant {
  players: number;
  decks: number;
  handSize: number;
  bottom: number;
}

export const VARIANTS: Record<number, Variant> = {
  2: { players: 2, decks: 1, handSize: 17, bottom: 20 },
  3: { players: 3, decks: 1, handSize: 17, bottom: 3 },
  4: { players: 4, decks: 2, handSize: 25, bottom: 8 }
};

export const DEFAULT_SETTINGS: GameSettings = {
  players: 3,
  baseScore: 10,
  turnSeconds: 25,
  botFill: true,
  allowSpectator: true
};

export const AVATARS = ["tiger", "panda", "fox", "dog", "pig", "frog", "rabbit", "bear"] as const;
export type AvatarId = (typeof AVATARS)[number];

export interface PlayerView {
  seat: number;
  userId: string | null;
  name: string;
  avatar: string;
  isBot: boolean;
  ready: boolean;
  online: boolean;
  handCount: number;
  role: Role | null;
  bid: number | null;
  score: number;
  auto: boolean;
  passed: boolean;
  seatState: "occupied" | "empty";
}

export interface HistoryItem {
  seat: number;
  cards: Card[];
  combo: Combo;
  action: "play";
}

export interface LastPlay {
  seat: number;
  cards: Card[];
  combo: Combo;
}

export interface ResultView {
  winnerSeat: number;
  winnerRole: Role;
  landlordSeat: number;
  baseScore: number;
  multiplier: number;
  spring: boolean;
  deltas: number[];
  scores: number[];
  bombCount: number;
  handCards: Record<string, Card[]>;
}

export interface GameView {
  roomCode: string;
  hostSeat: number;
  settings: GameSettings;
  variant: Variant;
  players: PlayerView[];
  phase: Phase;
  turn: number;
  landlordSeat: number | null;
  bottom: Card[];
  bottomRevealed: boolean;
  multiplier: number;
  lastPlay: LastPlay | null;
  /** Full play history for this round (up to 200 entries) so the card counter stays accurate. */
  history: HistoryItem[];
  deadline: number;
  turnSeconds: number;
  round: number;
  log: string[];
  result: ResultView | null;
  serverTime: number;
}

export interface RoomInfoSeat {
  seat: number;
  userId: string | null;
  bot: boolean;
  online: boolean;
  ready: boolean;
  cards: number;
}

export interface RoomInfo {
  exists: boolean;
  code?: string;
  phase?: Phase;
  turn?: number;
  round?: number;
  emptySince?: number;
  now?: number;
  seats?: RoomInfoSeat[];
  humans?: number;
  onlineHumans?: number;
}

export interface RoomListItem {
  code: string;
  hostName: string;
  players: number;
  capacity: number;
  status: "waiting" | "playing";
  baseScore: number;
  updatedAt: number;
}

export interface UserProfile {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  coins: number;
  wins: number;
  losses: number;
  draws: number;
  createdAt?: number;
}

/* ---------------------------------------------------------------- WebSocket */

export interface PlayEvent {
  t: "play";
  seat: number;
  cards: Card[];
  combo: Combo;
  bomb: boolean;
}

export type ServerEvent =
  | { t: "deal" }
  | { t: "bid"; seat: number; score: number }
  | PlayEvent
  | { t: "pass"; seat: number }
  | { t: "turn"; seat: number }
  | { t: "chat"; seat: number; name: string; text: string }
  | { t: "settle"; result: ResultView }
  | { t: "system"; text: string }
  | { t: "ready"; seat: number; ready: boolean }
  | { t: "auto"; seat: number; on: boolean };

export type ClientMessage =
  | { t: "ping" }
  | { t: "ready"; ready: boolean }
  | { t: "start" }
  | { t: "bid"; score: 0 | 1 | 2 | 3 }
  | { t: "play"; cards: string[] }
  | { t: "pass" }
  | { t: "hint" }
  | { t: "chat"; text: string }
  | { t: "auto"; on: boolean }
  | { t: "settings"; patch: Partial<GameSettings> }
  | { t: "addBot" }
  | { t: "kick"; seat: number }
  | { t: "leave" };

export type ServerMessage =
  | { t: "state"; state: GameView; hand: Card[]; seat: number; events: ServerEvent[] }
  | { t: "hint"; cards: string[] | null }
  | { t: "error"; message: string }
  | { t: "closed"; reason: string }
  | { t: "pong" };

/** AI context passed to shared/ai functions. */
export interface AiContext {
  mySeat: number;
  landlordSeat: number | null;
  handCounts: number[];
  lastPlaySeat: number | null;
  /** Cards already played by anyone (for card counting). */
  playedCards?: Card[];
  /** Cards on the table as bottom cards (revealed after landlord decided). */
  bottomCards?: Card[];
  variant?: Variant;
}

/**
 * Client-side game session shape returned by useGameSession (T5) and consumed by GameScreen (T2/T7).
 * The preview mock in web/src/dev/mockState.ts must implement the same shape.
 */
export interface GameSession {
  state: GameView | null;
  hand: Card[];
  /** Seat index of this client; -1 means spectator. */
  seat: number;
  connected: boolean;
  error: string | null;
  events: ServerEvent[];
  eventSeq: number;
  /** serverTime - Date.now() in ms, used to display the turn countdown. */
  clockOffset: number;
  hintCards: string[] | null;
  send: (msg: ClientMessage) => void;
  clearError: () => void;
}
