import { COUNTER_RANKS } from "../lib/counter";
import { rankLabel } from "../lib/format";
import { Icon } from "./Icon";

export function Counter({ remaining, onClose }: { remaining: Map<number, number> | Record<number, number>; onClose?: () => void }) {
  const get = (rank: number) => remaining instanceof Map ? remaining.get(rank) ?? 0 : remaining[rank] ?? 0;
  return <aside className="counter-drawer" aria-label="记牌器"><div className="counter-drawer__head"><span><Icon name="counter" size={17} /> 记牌器</span>{onClose && <button className="btn btn--ghost btn--icon" aria-label="关闭记牌器" onClick={onClose}><Icon name="close" size={16} /></button>}</div><div className="counter-grid">{COUNTER_RANKS.map((rank) => { const count = get(rank); return <div className={`counter-cell ${count === 0 ? "is-empty" : ""}`} key={rank}><span className="counter-cell__rank">{rankLabel(rank)}</span><span className="counter-cell__count">{count}</span></div>; })}</div></aside>;
}
