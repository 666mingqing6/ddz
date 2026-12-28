import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDeck } from "@shared/cards";
import { detectCombo } from "@shared/rules";
import { VARIANTS, type Card, type HistoryItem, type ServerEvent } from "@shared/types";
import { ActionBar, inspectSelection, nextHint } from "../../web/src/components/ActionBar";
import { Chat } from "../../web/src/components/Chat";
import { remainingCards } from "../../web/src/components/Counter";
import { createMockSession, mockUser } from "../../web/src/dev/mockState";
import { GameScreen, playEventAudio } from "../../web/src/screens/GameScreen";
import * as audio from "../../web/src/lib/audio";
import * as speech from "../../web/src/lib/speech";

const deck = createDeck(2);
const cards = (...ids: string[]) => ids.map(id => deck.find(card => card.id === id)!);
const ids = (hand: Card[]) => hand.map(card => card.id);
const single = (card: Card) => detectCombo([card])!;
const result = createMockSession("settled").state!.result!;
const noop = () => {};

describe("play controls", () => {
  const hand = cards("S3-0", "H3-0", "S4-0", "S5-0", "S6-0", "S7-0", "J16-0", "J17-0", "J16-1", "J17-1");

  it("checks the exact physical cards and compares against the previous play in the right order", () => {
    const target = single(hand[2]);
    expect(inspectSelection(hand, ["S3-0"], target)).toEqual({ label: "单牌", canPlay: false });
    expect(inspectSelection(hand, ["S5-0"], target).canPlay).toBe(true);
    expect(inspectSelection(hand, ["S3-0", "H3-0"], target)).toEqual({ label: "对子", canPlay: false });
    expect(inspectSelection(hand, ["S3-0", "H3-0"], null).canPlay).toBe(true);
    for (const invalid of [[], ["S3-0", "S4-0"], ["S3-0", "S3-0"], ["S3-0", "H3-1"]]) {
      expect(inspectSelection(hand, invalid, null)).toEqual({ label: "", canPlay: false });
    }
  });

  it("uses shared labels for chains, same-colour joker pairs, rockets and king bombs", () => {
    const rocket = detectCombo(hand.slice(6, 8));
    expect(inspectSelection(hand, ["S7-0", "S5-0", "S6-0", "S3-0", "S4-0"], null)).toEqual({ label: "顺子", canPlay: true });
    expect(inspectSelection(hand, ["J16-0", "J16-1"], null)).toEqual({ label: "对子", canPlay: true });
    expect(inspectSelection(hand, ["J16-1", "J17-1"], rocket)).toEqual({ label: "王炸", canPlay: false });
    expect(inspectSelection(hand, ids(hand.slice(6)), rocket)).toEqual({ label: "天王炸", canPlay: true });
  });

  it("cycles from a server suggestion without repeating it in different ID order", () => {
    const pairs = cards("S4-0", "H4-0", "S5-0", "H5-0");
    const target = detectCombo(hand.slice(0, 2));
    const first = ["H5-0", "S5-0"];
    const cycle = { first, index: 1 };
    expect(nextHint(cycle, pairs, target)?.slice().sort()).toEqual(["H4-0", "S4-0"]);
    expect(nextHint(cycle, pairs, target)).toEqual(first);
    expect(nextHint(cycle, pairs, target)?.slice().sort()).toEqual(["H4-0", "S4-0"]);
  });

  it("cycles locally without a response and reports an unbeatable table", () => {
    const small = cards("S3-0", "S4-0", "S5-0");
    const cycle = { index: 0 };
    expect([0, 1, 2].map(() => nextHint(cycle, small, single(small[0])))).toEqual([["S4-0"], ["S5-0"], ["S4-0"]]);
    expect(nextHint({ index: 0 }, small, single(small[2]))).toBeUndefined();
  });

  it("shows a disabled play reason and prevents passing on the lead", () => {
    const props = {
      phase: "playing" as const, isMyTurn: true, isHost: false, myReady: true, myAuto: false, selectedCount: 2,
      canPlay: false, canPass: true, comboLabel: "对子", onBid: noop, onHint: noop, onPass: noop,
      onPlay: noop, onToggleReady: noop, onToggleAuto: noop, onStart: noop
    };
    const html = renderToStaticMarkup(createElement(ActionBar, props));
    expect(html).toContain("对子 · 压不过");
    expect(html).toMatch(/aria-keyshortcuts="Space Enter"[^>]*disabled/);
    const lead = renderToStaticMarkup(createElement(ActionBar, { ...props, canPlay: true, canPass: false }));
    expect(lead).toMatch(/aria-keyshortcuts="P"[^>]*disabled/);
    expect(lead).not.toContain("压不过");
    const invalid = renderToStaticMarkup(createElement(ActionBar, { ...props, comboLabel: "" }));
    expect(invalid).toContain("牌型不合法");
  });
});

describe("chat controls", () => {
  const render = (disabled: boolean) => renderToStaticMarkup(createElement(Chat, {
    disabled, quickPhrases: ["加油"], bubbles: [], voiceOn: true, sfxOn: true,
    onSend: noop, onToggleVoice: noop, onToggleSfx: noop, onClose: noop
  }));

  it("focuses the new input and keeps quick chat available with an empty draft", () => {
    const html = render(false);
    expect(html).toMatch(/<input[^>]*autofocus=""[^>]*aria-label="聊天内容"/i);
    expect(html).toContain("<button>加油</button>");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>发送/);
  });

  it("blocks both send paths while disconnected and leaves the draft editable", () => {
    const html = render(true);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>加油/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>发送/);
    expect(html).not.toMatch(/<input[^>]*disabled/);
  });
});

describe("remaining cards", () => {
  const historyOf = (played: Card[]): HistoryItem[] => played.map(card => ({
    action: "play", seat: 1, cards: [card], combo: single(card)
  }));

  it.each([2, 3, 4])("starts with exactly the shared deck for %i seats and ignores hidden bottom cards", players => {
    const variant = VARIANTS[players];
    const counts = remainingCards({ variant, history: [], bottomRevealed: false, bottom: deck.slice(0, 3) }, []);
    expect([...counts.values()].reduce((sum, n) => sum + n, 0)).toBe(createDeck(variant.decks).length);
    expect(counts.get(16)).toBe(variant.decks);
    expect(counts.get(17)).toBe(variant.decks);
  });

  it("includes plays older than the last 30 and counts every physical ID only once", () => {
    const played = deck.slice(0, 42);
    const history = historyOf(played);
    const hand = cards("J16-0", "S3-1");
    const bottom = cards("S3-0", "J16-0", "J17-1", "H3-1");
    const counts = remainingCards({ variant: VARIANTS[4], history, bottom, bottomRevealed: true }, hand);
    expect(counts.get(3)).toBe(2);
    expect(counts.get(16)).toBe(1);
    expect(counts.get(17)).toBe(1);
    expect([...counts.values()].reduce((sum, n) => sum + n, 0)).toBe(108 - 42 - 2 - 2);
    expect(history).toHaveLength(42);
  });

  it("leaves zero after a complete two-deck history even with revealed bottom cards", () => {
    const counts = remainingCards({ variant: VARIANTS[4], history: historyOf(deck), bottom: deck.slice(-8), bottomRevealed: true }, []);
    expect([...counts.values()]).toEqual(Array(15).fill(0));
  });
});

describe("table snapshot rendering", () => {
  function render(name: string, seat: number) {
    const session = { ...createMockSession(name), seat, events: [], eventSeq: 0 };
    return renderToStaticMarkup(createElement(GameScreen, { session, user: mockUser, onLeave: noop }));
  }

  it("shows four separate seats without even a non-empty mock hand or any actions to spectators", () => {
    const html = render("playing4", -1);
    expect(html).toContain("观战中");
    expect(html).toContain("退出观战");
    expect(html).toContain('data-play-position="left"');
    expect(html).toContain("对子 · 长安小鹿");
    for (const position of ["left", "top", "right", "bottom"]) expect(html).toContain(`seat--${position}`);
    expect(html).not.toContain("hand-zone");
    expect(html).not.toContain("action-bar");
  });

  it("restores a winner's dialog and celebration without a settle event", () => {
    const html = render("settled", 0);
    expect(html).toContain('role="dialog"');
    expect(html).toContain("地主获胜");
    expect(html).toContain("confetti--win");
    expect(html).toContain("+10240");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>已准备，等待牌友/);
    expect(render("playing3", 0)).not.toContain('role="dialog"');
  });

  it("enables the rematch button only for players who have not readied up", () => {
    const session = createMockSession("settled");
    const { state } = session;
    const players = state!.players.map(player => ({ ...player, ready: false }));
    const html = renderToStaticMarkup(createElement(GameScreen, {
      session: { ...session, state: { ...state!, players } }, user: mockUser, onLeave: noop
    }));
    expect(html).toContain('class="btn btn--primary">再来一局</button>');
  });

  it("has no personal score, victory effects or ready button for spectators", () => {
    const html = render("settled", -1);
    expect(html).toContain("本局结束");
    expect(html).not.toContain("result-modal__score");
    expect(html).not.toContain("confetti");
    expect(html).not.toContain("再来一局");
    expect(render("settled", 1)).toContain("惜败");
  });
});

describe("event audio", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("dispatches every action including special plays and only cues the local turn", () => {
    const sfx = vi.spyOn(audio, "playSfx").mockImplementation(noop);
    const combo = vi.spyOn(speech, "announceCombo").mockImplementation(noop);
    const bid = vi.spyOn(speech, "announceBid").mockImplementation(noop);
    const pass = vi.spyOn(speech, "announcePass").mockImplementation(noop);
    const events: ServerEvent[] = [
      { t: "deal" }, { t: "turn", seat: 1 }, { t: "bid", seat: 1, score: 2 },
      { t: "pass", seat: 1 }, { t: "turn", seat: 0 }
    ];
    for (const event of events) playEventAudio(event, 0, "bidding");
    for (const type of ["single", "bomb", "rocket", "kingbomb"] as const) {
      playEventAudio({ t: "play", seat: 1, cards: [], combo: { type, rank: 17, len: 1, size: 1 }, bomb: type !== "single" }, 0, "playing");
    }
    expect(sfx.mock.calls.map(([name]) => name)).toEqual(["deal", "bid", "pass", "turn", "play", "bomb", "rocket", "kingbomb"]);
    expect(sfx).toHaveBeenCalledWith("bid", { score: 2 });
    expect(bid).toHaveBeenCalledWith(2);
    expect(pass).toHaveBeenCalledOnce();
    expect(combo).toHaveBeenCalledTimes(4);
  });

  it("uses the team's result and never announces a personal loss to a spectator", () => {
    const sfx = vi.spyOn(audio, "playSfx").mockImplementation(noop);
    const bgm = vi.spyOn(audio, "setBgmMode").mockImplementation(noop);
    const voice = vi.spyOn(speech, "announceResult").mockImplementation(noop);
    const farmersWin = { ...result, winnerRole: "farmer" as const, winnerSeat: 1, deltas: [-20, 10, 10] };
    for (const seat of [2, 0, -1]) playEventAudio({ t: "settle", result: farmersWin }, seat, "settled");
    expect(sfx.mock.calls).toEqual([["win"], ["lose"]]);
    expect(bgm.mock.calls).toEqual([["win"], ["lose"]]);
    expect(voice.mock.calls).toEqual([[true, true], [false, true]]);
  });
});
