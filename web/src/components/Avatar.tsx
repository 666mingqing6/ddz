import type { CSSProperties } from "react";

const palette: Record<string, [string, string, string]> = {
  tiger: ["#f5b342", "#7d3a18", "#fff1bf"], panda: ["#f6f1e5", "#202c2a", "#ffffff"], fox: ["#e97d3b", "#77311d", "#ffe1ad"], dog: ["#d6a774", "#5b321e", "#fff0cf"], pig: ["#ef9fa7", "#b74667", "#fff1dc"], frog: ["#77c86d", "#246147", "#e8ffbd"], rabbit: ["#efe1da", "#925c74", "#ffffff"], bear: ["#a8754d", "#543522", "#f8dfad"]
};
const emojiAliases: Record<string, string> = { "🐯": "tiger", "🐼": "panda", "🦊": "fox", "🐶": "dog", "🐷": "pig", "🐸": "frog", "🐰": "rabbit", "🐻": "bear" };

export function Avatar({ id, size = 48, ring = false }: { id: string; size?: number; ring?: boolean }) {
  const resolvedId = emojiAliases[id] ?? id;
  const [base, dark, light] = palette[resolvedId] ?? ["#6db49a", "#174c3c", "#e9ffdc"];
  const style = { "--avatar-base": base, "--avatar-dark": dark, "--avatar-light": light } as CSSProperties;
  return <div className={`avatar ${ring ? "avatar--ring" : ""}`} style={{ ...style, width: size, height: size }} role="img" aria-label={`${id}头像`}>
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <defs><linearGradient id={`avatar-${resolvedId}-${size}`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={light} /><stop offset="1" stopColor={base} /></linearGradient></defs>
      <circle cx="40" cy="42" r="34" fill={`url(#avatar-${resolvedId}-${size})`} />
      <path d="M17 30 18 12l16 12m32 6-1-18-16 12" fill={base} stroke={dark} strokeWidth="3" strokeLinejoin="round" />
      <ellipse cx="40" cy="49" rx="23" ry="20" fill={light} opacity=".9" />
      <circle cx="30" cy="42" r="3.6" fill={dark} /><circle cx="50" cy="42" r="3.6" fill={dark} />
      <path d="M36 51q4 4 8 0" fill="none" stroke={dark} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M24 34q6-7 12-4m8 0q6-3 12 4" fill="none" stroke={dark} strokeWidth="2.4" strokeLinecap="round" opacity=".8" />
    </svg>
  </div>;
}
