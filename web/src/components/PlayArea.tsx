import type { CSSProperties } from "react";
import type { LastPlay } from "@shared/types";
import { Card } from "./Card";
import { comboLabel } from "../lib/format";

export function PlayArea({ lastPlay, mySeat, seatCount, comboText }: { lastPlay: LastPlay | null; mySeat: number; seatCount: number; comboText: string }) {
  if (!lastPlay) return <div className="play-area" aria-label="出牌区" />;
  const position = lastPlay.seat === mySeat ? "me" : seatCount === 3 ? (lastPlay.seat < mySeat ? "left" : "right") : ["left", "top", "right"][(lastPlay.seat - mySeat + seatCount) % seatCount - 1] ?? "top";
  const { cards } = lastPlay;
  const long = cards.length > 12;
  const rows = Math.ceil(cards.length / 18);
  const style = long ? { "--play-columns": Math.ceil(cards.length / rows) } as CSSProperties : undefined;
  return <div className="play-area" aria-label="出牌区">
    <div className={`play-area__slot play-area__slot--${position}${long ? " play-area__slot--long" : ""}`}
      key={`${lastPlay.seat}-${cards.map(card => card.id).join(",")}`}>
      <div className="play-area__cards" style={style}>
        {cards.map(card => <Card key={card.id} card={card} small />)}
      </div>
      <span className="play-area__label">
        <span>{comboText || comboLabel(lastPlay.combo)}</span> · {cards.length} 张
      </span>
    </div>
  </div>;
}
