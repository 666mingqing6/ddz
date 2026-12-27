import type { PlayerView, ResultView } from "@shared/types";
import { Avatar } from "./Avatar";
import { formatScore } from "../lib/format";

export function ResultModal({ result, players, mySeat, onAgain, onLeave }: { result: ResultView; players: PlayerView[]; mySeat: number; onAgain: () => void; onLeave: () => void }) {
  const won = result.winnerSeat === mySeat || result.winnerRole === players[mySeat]?.role;
  const title = result.winnerRole === "landlord" ? "地主获胜" : "农民获胜";
  const delta = mySeat >= 0 ? result.deltas[mySeat] ?? 0 : 0;
  return <div className="modal-backdrop"><section className="result-modal" role="dialog" aria-modal="true" aria-labelledby="result-title"><h2 id="result-title" className="result-modal__title">{won ? "胜利" : "本局结束"}</h2><p className="result-modal__subtitle">{title} · {result.spring ? "春天" : "常规对局"}</p><div className="result-modal__score"><span>{formatScore(delta)}</span><small>金币</small></div><div className="result-modal__chips"><span className="hud-pill">底分 {result.baseScore}</span><span className="hud-pill">倍数 ×{result.multiplier}</span>{result.bombCount > 0 && <span className="hud-pill">炸弹 {result.bombCount}</span>}</div><table className="result-table"><thead><tr><th>牌友</th><th>身份</th><th>得分</th></tr></thead><tbody>{players.map((player, index) => <tr key={player.seat}><td><span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><Avatar id={player.avatar} size={26} /> <span className="truncate">{player.name}</span></span></td><td>{player.role === "landlord" ? "地主" : "农民"}</td><td>{formatScore(result.deltas[index] ?? 0)}</td></tr>)}</tbody></table><div className="result-modal__actions"><button className="btn btn--ghost" onClick={onLeave}>离开</button><button className="btn btn--primary" onClick={onAgain}>再来一局</button></div></section></div>;
}
