import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { DEFAULT_SETTINGS, VARIANTS, type GameSettings, type RoomListItem, type UserProfile } from "@shared/types";
import { Avatar } from "../components/Avatar";
import { Card } from "../components/Card";
import { Icon } from "../components/Icon";
import { Logo } from "../components/Logo";
import { Toast } from "../components/Toast";
import { createRoom, history, listRooms, me, parseRoomCode, type MatchRow } from "../lib/api";
import { clearSession } from "../lib/auth-fetch";
import { formatScore } from "../lib/format";
import { getAudioPrefs, setAudioPrefs, type AudioPrefs } from "../lib/storage";

interface LobbyScreenProps {
  user: UserProfile;
  onEnter: (code: string) => void;
  onLogout: () => void;
  onUserChange: (user: UserProfile) => void;
}

type EnterRoom = LobbyScreenProps["onEnter"];
type HandleError = (error: unknown) => string;

const sounds = [
  { key: "sfx", label: "音效", on: "volume", off: "volumeOff" },
  { key: "bgm", label: "音乐", on: "music", off: "musicOff" },
  { key: "voice", label: "语音", on: "chat", off: "chatOff" }
] as const;

function LobbyHeader({ onLogout }: { onLogout: () => void }) {
  const [audio, setAudio] = useState(getAudioPrefs);
  function toggle(key: keyof AudioPrefs) {
    const next = { ...audio, [key]: !audio[key] };
    setAudioPrefs(next);
    setAudio(next);
  }
  return <header className="lobby-header">
    <Logo small />
    <h1>游戏大厅</h1>
    <div className="lobby-audio" role="group" aria-label="声音设置">
      {sounds.map(({ key, label, on, off }) => <button type="button" key={key}
        aria-pressed={audio[key]} aria-label={label} title={`${audio[key] ? "关闭" : "开启"}${label}`}
        onClick={() => toggle(key)}>
        <Icon name={audio[key] ? on : off} size={18} /><span>{label}</span>
      </button>)}
    </div>
    <button type="button" className="lobby-logout" onClick={onLogout} aria-label="退出登录" title="退出登录">
      <Icon name="logout" size={18} /><span>退出</span>
    </button>
  </header>;
}

function Profile({ user, onHistory }: { user: UserProfile; onHistory: () => void }) {
  const total = user.wins + user.losses;
  const winRate = total ? Math.round(user.wins / total * 100) : 0;
  const guest = !user.username || user.id.startsWith("guest_");
  return <section className="lobby-panel lobby-profile" aria-label="我的资料">
    <div className="profile-user">
      <Avatar size={52} id={user.avatar} ring />
      <div className="profile-name">
        <h2 className="truncate" title={user.nickname}>{user.nickname}</h2>
        <span className="truncate">{guest ? "游客" : `@${user.username}`}</span>
      </div>
      <button className="btn btn--ghost" onClick={onHistory} aria-haspopup="dialog">
        <Icon name="counter" size={17} />战绩
      </button>
    </div>
    <dl className="profile-stats">
      <div><dt>金币</dt><dd title={String(user.coins)}>
        <Icon name="coin" size={17} /><span className="truncate">{user.coins.toLocaleString("zh-CN")}</span>
      </dd></div>
      <div><dt>胜</dt><dd>{user.wins}</dd></div>
      <div><dt>负</dt><dd>{user.losses}</dd></div>
      <div><dt>胜率</dt><dd>{winRate}%</dd></div>
    </dl>
  </section>;
}

function Options<T extends number>({ label, values, unit, value, onChange }: {
  label: string; values: readonly T[]; unit?: string; value: T; onChange: (selected: T) => void;
}) {
  return <div className="room-options" role="group" aria-label={label}>
    <span>{label}</span>
    {values.map(option => <button type="button" key={option} aria-pressed={value === option}
      onClick={() => onChange(option)}>{option}{unit}</button>)}
  </div>;
}

function RoomCreator({ onEnter, onError }: { onEnter: EnterRoom; onError: HandleError }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const { players, baseScore, turnSeconds } = settings;
  const { handSize, bottom } = VARIANTS[players];
  const variant = players === 2 ? "双人" : players === 3 ? "经典" : "两副牌";

  async function create() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const { code } = await createRoom(settings);
      if (active.current) onEnter(code);
    } catch (err) {
      if (active.current) setError(onError(err));
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return <section className="lobby-panel room-creator" aria-labelledby="create-heading">
    <h2 id="create-heading"><Icon name="settings" />创建房间</h2>
    <fieldset disabled={busy}>
      <Options label="人数" values={[2, 3, 4] as const} unit=" 人" value={players}
        onChange={players => setSettings({ ...settings, players })} />
      <p className="room-variant" aria-live="polite">
        {variant} · 每人 {handSize} 张 + {bottom} 张底牌{players === 2 && "全归地主"}
      </p>
      <Options label="底分" values={[5, 10, 20, 50]} value={baseScore}
        onChange={baseScore => setSettings({ ...settings, baseScore })} />
      <Options label="每回合" values={[15, 25, 40]} unit=" 秒" value={turnSeconds}
        onChange={turnSeconds => setSettings({ ...settings, turnSeconds })} />
      <div className="room-toggles">
        {(["botFill", "allowSpectator"] as const).map(key => <button type="button" role="switch"
          aria-checked={settings[key]} key={key} onClick={() => setSettings({ ...settings, [key]: !settings[key] })}>
          <Icon name={key === "botFill" ? "robot" : "eye"} size={18} />
          {key === "botFill" ? "机器人补位" : "允许观战"}
          <span aria-hidden="true" />
        </button>)}
      </div>
    </fieldset>
    {error && <p className="lobby-error" role="alert">{error}</p>}
    <button type="button" className="btn btn--primary room-create-button"
      aria-busy={busy} disabled={busy} onClick={create}>
      <Icon name={busy ? "refresh" : "play"} size={18} />{busy ? "正在创建…" : "创建房间"}
    </button>
  </section>;
}

function JoinRoom({ onEnter }: { onEnter: EnterRoom }) {
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  function join(event: FormEvent) {
    event.preventDefault();
    const code = parseRoomCode(value);
    if (!code) return setInvalid(true);
    onEnter(code);
  }
  return <form className="lobby-panel lobby-join" onSubmit={join}>
    <label htmlFor="room-code"><Icon name="users" />加入房间</label>
    <input id="room-code" aria-label="房间号" placeholder="输入 4–8 位房间号" value={value}
      autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-invalid={invalid}
      aria-describedby={invalid ? "room-error" : undefined}
      onChange={event => { setValue(event.target.value.toUpperCase()); setInvalid(false); }} />
    <button className="btn btn--gold" type="submit">加入</button>
    {invalid && <p id="room-error" className="lobby-error" role="alert">请输入 4–8 位字母或数字组成的房间号</p>}
  </form>;
}

function RoomList({ onEnter, onError }: { onEnter: EnterRoom; onError: HandleError }) {
  const [rooms, setRooms] = useState<RoomListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);

  useEffect(() => {
    let active = true;
    let pending = false;
    async function load() {
      if (pending || !active) return;
      pending = true;
      setLoading(true);
      try {
        const list = await listRooms();
        if (active) {
          setRooms(list);
          setError("");
        }
      } catch (err) {
        if (active) setError(onError(err));
      } finally {
        pending = false;
        if (active) setLoading(false);
      }
    }
    void load();
    const poll = window.setInterval(load, 8000);
    return () => { active = false; window.clearInterval(poll); };
  }, [revision, onError]);

  return <section className="lobby-panel room-list" aria-labelledby="rooms-heading">
    <header className="lobby-section-head">
      <h2 id="rooms-heading"><Icon name="counter" />房间列表{rooms.length > 0 && <small>{rooms.length}</small>}</h2>
      <button className="btn btn--ghost" disabled={loading} aria-busy={loading}
        onClick={() => refresh(current => current + 1)}><Icon name="refresh" size={16} />刷新</button>
    </header>
    {error && <p className="lobby-error" role="alert">{error}</p>}
    {!rooms.length && !error && <div className="lobby-empty" role="status">
      <div aria-hidden="true"><Card faceDown small /><Card faceDown small /><Card faceDown small /></div>
      {loading ? "正在查找房间…" : "暂无房间，创建一桌邀请好友吧"}
    </div>}
    {rooms.length > 0 && <ul className="room-list-items">
      {rooms.map(room => <li key={room.code} className="room-item">
        <div className="room-summary">
          <strong>{room.code}</strong>
          <span className="room-status" data-status={room.status}>{room.status === "waiting" ? "等待中" : "对局中"}</span>
          <span className="room-host truncate" title={room.hostName}>房主 {room.hostName}</span>
        </div>
        <div className="room-info">
          <span><Icon name="users" size={15} />{room.players}/{room.capacity}</span>
          <span>底分 {room.baseScore}</span>
        </div>
        <button className="btn btn--ghost" onClick={() => onEnter(room.code)}>加入</button>
      </li>)}
    </ul>}
  </section>;
}

function matchDetails(row: MatchRow, userId: string) {
  let spring = row.spring === true || row.spring === 1;
  let delta: number | undefined;
  try {
    const payload = JSON.parse(row.payload);
    spring ||= payload?.spring === true || payload?.spring === 1;
    if (Array.isArray(payload?.seats)) {
      const mine = payload.seats.find((seat: { userId?: string } | null) => seat?.userId === userId);
      if (Number.isFinite(mine?.delta)) delta = mine.delta;
    }
  } catch {
    // Older matches may have no readable seat breakdown.
  }
  return { spring, delta };
}

const matchDate = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false
});

function HistoryDialog({ userId, onClose, onError }: {
  userId: string; onClose: () => void; onError: HandleError;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<MatchRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const dialog = ref.current!;
    dialog.showModal();
    queueMicrotask(async () => {
      if (!active) return;
      try {
        const matches = await history();
        if (active) setRows(matches.slice(0, 20));
      } catch (err) {
        if (active) setError(onError(err));
      }
    });
    return () => { active = false; dialog.close(); };
  }, [onError]);

  return <dialog ref={ref} className="history-dialog" aria-labelledby="history-heading" onCancel={onClose}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="history-body">
      <header className="lobby-section-head">
        <h2 id="history-heading">我的战绩 <small>最近 20 局</small></h2>
        <button className="btn btn--ghost btn--icon" onClick={onClose} aria-label="关闭战绩"><Icon name="close" /></button>
      </header>
      {error ? <p className="lobby-error" role="alert">{error}</p>
        : !rows?.length ? <p className="lobby-empty" role="status">{rows ? "暂无战绩，去玩一局吧" : "正在读取战绩…"}</p>
        : <ol className="history-list">
          {rows.map((row, index) => {
            const { spring, delta } = matchDetails(row, userId);
            return <li key={`${row.created_at}-${index}`}>
              <div>
                <strong>{row.winner_role === "landlord" ? "地主" : "农民"}获胜</strong>
                {spring && <span className="badge badge--landlord">春天</span>}
                <small>{matchDate.format(row.created_at)} · 第 {row.round} 局</small>
              </div>
              <div>
                {delta !== undefined && <strong className={delta < 0 ? "history-loss" : "history-gain"}>
                  <Icon name="coin" size={15} />{formatScore(delta)}
                </strong>}
                <small>底分 {row.base_score} · ×{row.multiplier}</small>
              </div>
            </li>;
          })}
        </ol>}
    </div>
  </dialog>;
}

export function LobbyScreen({ user, onEnter, onLogout, onUserChange }: LobbyScreenProps) {
  const [showHistory, setShowHistory] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const logout = useCallback(() => {
    clearSession();
    onLogout();
  }, [onLogout]);

  const handleError = useCallback((err: unknown) => {
    const message = err instanceof Error ? err.message : "网络异常，请稍后重试";
    // The API helper may expose just the Worker's error message.
    if ((err && typeof err === "object" && "status" in err && err.status === 401)
      || /未登录|登录已过期|请重新登录|\b401\b/.test(message)) logout();
    return message;
  }, [logout]);

  useEffect(() => {
    let active = true;
    me().then(profile => {
      if (active) onUserChange(profile);
    }).catch(err => {
      if (active) setNotice(handleError(err));
    });
    return () => { active = false; };
  }, [handleError, onUserChange]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return <main className="lobby-screen">
    <div className="lobby-shell">
      <LobbyHeader onLogout={logout} />
      <div className="lobby-columns">
        <div className="lobby-column">
          <Profile user={user} onHistory={() => setShowHistory(true)} />
          <RoomCreator onEnter={onEnter} onError={handleError} />
        </div>
        <div className="lobby-column">
          <JoinRoom onEnter={onEnter} />
          <RoomList onEnter={onEnter} onError={handleError} />
        </div>
      </div>
    </div>
    {showHistory && <HistoryDialog userId={user.id} onClose={() => setShowHistory(false)} onError={handleError} />}
    <Toast message={notice} />
  </main>;
}
