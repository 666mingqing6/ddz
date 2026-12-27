import { Icon } from "./Icon";
export function SpectatorBar({ roomCode, onLeave }: { roomCode: string; onLeave: () => void }) { return <div className="spectator-bar"><span className="spectator-bar__label"><Icon name="eye" size={18} /> 观战中 · 房间 {roomCode}</span><button className="btn btn--ghost" onClick={onLeave}><Icon name="logout" size={17} />退出观战</button></div>; }
