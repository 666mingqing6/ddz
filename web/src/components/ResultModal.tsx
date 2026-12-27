import type { PlayerView, ResultView } from "@shared/types";
import { Avatar } from "./Avatar";
import { formatScore } from "../lib/format";

export function resultTone(result: ResultView, seat: number) {
  if (seat < 0) return null;
  const delta = result.deltas[seat] ?? 0;
  return delta > 0 ? "win" : delta < 0 ? "lose" : null;
}

interface ResultModalProps {
  result: ResultView;
  players: PlayerView[];
  mySeat: number;
  onAgain: () => void;
  onLeave: () => void;
  connected: boolean;
}

export function ResultModal({ result, players, mySeat, onAgain, onLeave, connected }: ResultModalProps) {
  const tone = resultTone(result, mySeat);
  const title = result.winnerRole === "landlord" ? "地主获胜" : "农民获胜";
  const ready = players[mySeat]?.ready;
  return <div className="modal-backdrop">
    <section className="result-modal" role="dialog" aria-modal="true" aria-labelledby="result-title">
      <h2 id="result-title" className="result-modal__title">
        {mySeat < 0 ? "本局结束" : tone === "win" ? "胜利" : tone === "lose" ? "惜败" : "平局"}
      </h2>
      <p className="result-modal__subtitle">{title} · {result.spring ? "春天" : "常规对局"}</p>
      {mySeat >= 0 && <div className="result-modal__score">
        <span>{formatScore(result.deltas[mySeat] ?? 0)}</span><small>金币</small>
      </div>}
      <div className="result-modal__chips">
        <span className="hud-pill">底分 {result.baseScore}</span>
        <span className="hud-pill">倍数 ×{result.multiplier}</span>
        {result.bombCount > 0 && <span className="hud-pill">炸弹 {result.bombCount}</span>}
      </div>
      <table className="result-table">
        <thead><tr><th>牌友</th><th>身份</th><th>得分</th></tr></thead>
        <tbody>{players.map(player => <tr key={player.seat}>
          <td><span className="result-table__player">
            <Avatar id={player.avatar} size={26} /><span className="truncate">{player.name}</span>
          </span></td>
          <td>{player.seat === result.landlordSeat ? "地主" : "农民"}</td>
          <td>{formatScore(result.deltas[player.seat] ?? 0)}</td>
        </tr>)}</tbody>
      </table>
      <div className="result-modal__actions">
        <button className="btn btn--ghost" onClick={onLeave}>{mySeat < 0 ? "退出观战" : "离开"}</button>
        {mySeat >= 0 && <button className="btn btn--primary" disabled={!connected || ready} onClick={onAgain}>
          {ready ? "已准备，等待牌友" : "再来一局"}
        </button>}
      </div>
    </section>
  </div>;
}
