import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Card as CardType } from "@shared/types";
import { Card } from "./Card";
import { useHandLayout } from "../hooks/useHandLayout";
import { useViewport } from "../hooks/useViewport";

export interface HandProps {
  cards: CardType[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  interactive: boolean;
  dealKey?: string | number;
  disabled?: boolean;
}

export function Hand({ cards, selectedIds, onToggle, interactive, dealKey, disabled = false }: HandProps) {
  const viewport = useViewport();
  const ref = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => setContainerWidth(Math.floor(entries[0]?.contentRect.width ?? 0)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const layout = useHandLayout({ containerWidth, count: cards.length, viewport });
  const rows = layout.rows === 2 ? [cards.slice(0, layout.perRow), cards.slice(layout.perRow)] : [cards];
  const handStyle = { "--card-w": `${layout.cardW}px`, "--card-h": `${layout.cardH}px`, "--hand-overlap": `${layout.overlap}px`, width: `${layout.width}px`, maxWidth: "100%" } as CSSProperties;
  return <div ref={ref} className={`hand-shell ${layout.rows === 2 ? "hand-shell--two-rows" : ""}`} data-deal-key={dealKey}>
    <div className={`hand ${layout.rows === 2 ? "hand--two-rows" : ""}`} style={handStyle}>
      {rows.map((row, rowIndex) => <div className="hand__row" key={`${dealKey ?? "hand"}-${rowIndex}`}>
        {row.map((card, index) => <Card key={card.id} card={card} selected={selectedIds.includes(card.id)} clickable={interactive && !disabled} animationDelay={index * 20 + rowIndex * 30} onClick={() => onToggle(card.id)} />)}
      </div>)}
    </div>
  </div>;
}
