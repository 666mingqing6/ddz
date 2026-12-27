import { useEffect, useState, type CSSProperties } from "react";
import "../../styles/effects.css";

const seals = { bomb: "炸弹", rocket: "王炸", kingbomb: "天王炸" };
const durations = { bomb: 800, rocket: 940, kingbomb: 1080 };

export interface BombFlashProps {
  kind: keyof typeof seals;
  showKey: number | string | null;
}

// The golden angle scatters the sparks evenly and keeps SSR and hydration identical.
const sparks = Array.from({ length: 18 }, (_, i) => (
  <i key={i} className="bomb-flash__spark" style={{
    "--angle": `${i * 137.508}deg`,
    "--reach": `${23 + (i * 17) % 26}vmin`,
    "--size": `${3 + (i * 7) % 6}px`,
    "--lag": `${(i * 43) % 90}ms`
  } as CSSProperties} />
));

function Burst({ kind }: Pick<BombFlashProps, "kind">) {
  const [visible, setVisible] = useState(true);
  const duration = durations[kind];
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(timer);
  }, [duration]);

  if (!visible) return null;
  return (
    <div className={`bomb-flash bomb-flash--${kind}`} aria-hidden="true"
      style={{ "--burst-duration": `${duration}ms` } as CSSProperties}>
      <div className="bomb-flash__ring" />
      {sparks}
      <div className="bomb-flash__seal">{seals[kind]}</div>
    </div>
  );
}

export function BombFlash({ kind, showKey }: BombFlashProps) {
  if (showKey === null) return null;
  return <Burst key={`${typeof showKey}:${showKey}`} kind={kind} />;
}
