import { useEffect, useState, type CSSProperties } from "react";
import "../../styles/effects.css";

export interface ConfettiProps {
  active: boolean;
  tone?: "win" | "lose";
}

// Each column gets one piece. Durations and delays leave time for the last
// piece to clear the viewport before the layer is removed.
const pieces = Array.from({ length: 36 }, (_, i) => (
  <i key={i} className={`confetti__piece${i % 5 === 0 ? " confetti__coin" : ""}`} style={{
    left: `${((i * 13) % 36 + 0.5) * 100 / 36}%`,
    "--lag": `${(i * 173) % 460}ms`,
    "--fall": `${1460 + (i * 137) % 570}ms`,
    "--drift": `${(i * 17) % 23 - 11}vw`,
    "--spin": `${(i % 2 ? 1 : -1) * (260 + (i * 113) % 460)}deg`
  } as CSSProperties} />
));

function Shower({ tone }: Required<Pick<ConfettiProps, "tone">>) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 2500);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;
  return (
    <div className={`confetti confetti--${tone}`} aria-hidden="true">
      {tone === "win" ? pieces : pieces.slice(0, 9)}
    </div>
  );
}

export function Confetti({ active, tone = "win" }: ConfettiProps) {
  return active ? <Shower key={tone} tone={tone} /> : null;
}
