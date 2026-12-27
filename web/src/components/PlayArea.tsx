import type { LastPlay } from "@shared/types";
import { Card } from "./Card";
import { comboLabel } from "../lib/format";

export function PlayArea({ lastPlay, mySeat, seatCount, comboText }: { lastPlay: LastPlay | null; mySeat: number; seatCount: number; comboText: string }) {
  if (!lastPlay) return <div className="play-area" aria-label="出牌区" />;
  const position = lastPlay.seat === mySeat ? "me" : seatCount === 3 ? (lastPlay.seat < mySeat ? "left" : "right") : ["left", "top", "right"][(lastPlay.seat - mySeat + seatCount) % seatCount - 1] ?? "top";
  return <div className="play-area" aria-label="出牌区"><div className={`play-area__slot play-area__slot--${position}`} key={`${lastPlay.seat}-${lastPlay.cards.map((card) => card.id).join(",")}`}><div className="play-area__cards">{lastPlay.cards.slice(0, 12).map((card) => <Card key={card.id} card={card} small />)}</div><span className="play-area__label">{comboText || comboLabel(lastPlay.combo)}</span></div></div>;
}
