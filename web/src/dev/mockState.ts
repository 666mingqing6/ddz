import type { Card, ClientMessage, GameSession, GameSettings, GameView, PlayerView, ResultView, ServerEvent, UserProfile, Variant } from "@shared/types";
import { VARIANTS } from "@shared/types";

const suits = ["S", "H", "C", "D"] as const;
const ranks = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] as const;

function makeDeck(decks = 1): Card[] {
  const cards: Card[] = [];
  for (let deck = 0; deck < decks; deck += 1) {
    for (const suit of suits) for (const rank of ranks) cards.push({ id: `${suit}${rank}-${deck}`, rank, suit });
  }
  return cards;
}

function makePlayers(count: number, phase: GameView["phase"]): PlayerView[] {
  const names = ["松风入弦", "长安小鹿", "云中客", "锦鲤不摸鱼"];
  const avatars = ["tiger", "panda", "fox", "rabbit"];
  return Array.from({ length: count }, (_, seat) => ({
    seat, userId: `mock-user-${seat}`, name: names[seat] ?? `牌友${seat + 1}`, avatar: avatars[seat] ?? "bear", isBot: seat > 0,
    ready: phase !== "waiting" || seat === 0, online: true, handCount: phase === "waiting" ? 0 : 17,
    role: phase === "waiting" || phase === "bidding" ? null : seat === 0 ? "landlord" : "farmer", bid: phase === "bidding" ? seat === 0 ? 2 : null : null,
    score: seat === 0 ? 1280 : 960, auto: false, passed: false, seatState: "occupied"
  }));
}

function makeState(name: string): GameView {
  const phase: GameView["phase"] = name === "waiting" ? "waiting" : name === "bidding" ? "bidding" : name === "settled" ? "settled" : "playing";
  const playersCount = name === "playing2" ? 2 : name === "playing4" ? 4 : 3;
  const variant: Variant = VARIANTS[playersCount];
  const settings: GameSettings = { players: playersCount as 2 | 3 | 4, baseScore: 10, turnSeconds: 25, botFill: true, allowSpectator: true };
  const deck = makeDeck(variant.decks);
  const handCount = name === "playing2" ? 37 : phase === "waiting" ? 0 : variant.handSize;
  const hand = deck.slice(0, handCount);
  const playCards = deck.slice(Math.max(0, handCount - 3), handCount);
  const bottomStart = name === "playing2" ? 34 : variant.decks === 2 ? 100 : 51;
  const bottom = deck.slice(bottomStart, bottomStart + variant.bottom);
  const players = makePlayers(playersCount, phase);
  if (name === "playing2") players.forEach((player) => { player.handCount = 37; });
  if (name === "playing4") players.forEach((player) => { player.handCount = 25; });
  const result: ResultView | null = name === "settled" ? {
    winnerSeat: 0, winnerRole: "landlord", landlordSeat: 0, baseScore: 10, multiplier: 1024, spring: true,
    deltas: [10240, -5120, -5120], scores: [11240, 4600, 3890], bombCount: 4,
    handCards: { "0": [], "1": deck.slice(25, 30), "2": deck.slice(30, 35) }
  } : null;
  const combo = { type: "pair" as const, rank: playCards[playCards.length - 1]?.rank ?? 8, len: 1, size: playCards.length };
  const history = phase === "playing" || phase === "settled" ? [{ seat: 1 % playersCount, cards: playCards, combo, action: "play" as const }] : [];
  return {
    roomCode: name === "settled" ? "JQ8K2M" : "A7Q3K9", hostSeat: 0, settings, variant, players, phase, turn: 0,
    landlordSeat: phase === "playing" || phase === "settled" ? 0 : null, bottom, bottomRevealed: phase === "playing" || phase === "settled",
    multiplier: name === "settled" ? 1024 : name === "playing4" ? 8 : 2, lastPlay: history[0] ? { seat: history[0].seat, cards: playCards, combo } : null,
    history, deadline: phase === "waiting" || phase === "settled" ? 0 : Date.now() + 18_000, turnSeconds: 25, round: name === "settled" ? 6 : 5,
    log: ["欢迎来到翠玉金阙", "牌局已同步"], result, serverTime: Date.now()
  };
}

export const mockUser: UserProfile = { id: "mock-user-0", username: "mock", nickname: "松风入弦", avatar: "tiger", coins: 12800, wins: 18, losses: 7, draws: 1 };
export const MOCK_STATES: Record<string, GameView> = {
  waiting: makeState("waiting"), bidding: makeState("bidding"), playing3: makeState("playing3"), playing2: makeState("playing2"),
  playing4: makeState("playing4"), settled: makeState("settled"), spectator: makeState("playing3")
};

export function createMockSession(stateName: string): GameSession {
  const key = stateName in MOCK_STATES ? stateName : "playing3";
  const state = MOCK_STATES[key];
  const deck = makeDeck(state.variant.decks);
  const count = key === "playing2" ? 37 : key === "waiting" ? 0 : state.variant.handSize;
  const events: ServerEvent[] = key === "playing3" || key === "playing4" ? [{ t: "deal" }, { t: "turn", seat: 0 }] : [];
  const hand = deck.slice(0, count);
  const send = (_message: ClientMessage) => undefined;
  return { state, hand, seat: key === "spectator" ? -1 : 0, connected: true, error: null, events, eventSeq: events.length,
    clockOffset: state.serverTime - Date.now(), hintCards: key.startsWith("playing") ? hand.slice(0, 2).map((card) => card.id) : null, send, clearError: () => undefined };
}
