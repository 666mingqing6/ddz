import { useState, type FormEvent, type KeyboardEvent } from "react";
import { AVATARS, type AvatarId, type UserProfile } from "@shared/types";
import { Avatar } from "../components/Avatar";
import { Card } from "../components/Card";
import { Icon } from "../components/Icon";
import { Logo } from "../components/Logo";
import { auth } from "../lib/api";
import { setSession } from "../lib/auth-fetch";

interface AuthScreenProps {
  initialCode?: string | null;
  onLogin: (user: UserProfile) => void;
}

const tabs = [
  { id: "login", label: "登录" },
  { id: "register", label: "注册" },
  { id: "guest", label: "游客" }
] as const;
type Mode = typeof tabs[number]["id"];
const avatarNames: Record<AvatarId, string> = {
  tiger: "老虎", panda: "熊猫", fox: "狐狸", dog: "小狗",
  pig: "小猪", frog: "青蛙", rabbit: "兔子", bear: "小熊"
};

function FloatingCards() {
  return <div className="auth-decor" aria-hidden="true">
    <div className="auth-decor__fan">
      <Card faceDown />
      <Card card={{ id: "spade", rank: 14, suit: "S" }} />
    </div>
    <div className="auth-decor__fan">
      <Card faceDown />
      <Card card={{ id: "heart", rank: 14, suit: "H" }} />
    </div>
  </div>;
}

export function AuthScreen({ initialCode, onLogin }: AuthScreenProps) {
  const [mode, setMode] = useState<Mode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [nickname, setNickname] = useState("");
  const [avatar, setAvatar] = useState<AvatarId>(AVATARS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function chooseMode(next: Mode) {
    if (next === mode || busy) return;
    setMode(next);
    setPassword("");
    setVisible(false);
    setError("");
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const offset = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(index + tabs.length + offset) % tabs.length].id;
    chooseMode(next);
    document.getElementById(`auth-tab-${next}`)?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const name = username.trim();
    if (mode !== "guest") {
      if (!/^[a-z0-9_]{3,16}$/.test(name)) return setError("用户名需为 3–16 位小写字母、数字或下划线");
      if (password.length < 6) return setError("密码至少需要 6 位");
    }
    if (mode !== "login" && nickname.trim().length > 12) return setError("昵称最多 12 个字");

    const profile = { nickname: nickname.trim() || undefined, avatar };
    setBusy(true);
    setError("");
    try {
      const result = mode === "guest" ? await auth.guest(profile)
        : mode === "register" ? await auth.register({ username: name, password, ...profile })
        : await auth.login({ username: name, password });
      setSession(result.token, result.user);
      onLogin(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "暂时无法登录，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-screen">
    <FloatingCards />
    <section className="auth-panel" aria-label="登录斗地主">
      <header className="auth-brand"><Logo /></header>
      {initialCode && <p className="auth-invite">
        好友邀请你加入房间 <strong>{initialCode}</strong>，登录后自动进入
      </p>}
      <div className="auth-tabs" role="tablist" aria-label="选择登录方式">
        {tabs.map(({ id, label }, index) => <button
          type="button" key={id} id={`auth-tab-${id}`} role="tab"
          aria-controls="auth-form" aria-selected={mode === id} tabIndex={mode === id ? 0 : -1}
          disabled={busy} onClick={() => chooseMode(id)} onKeyDown={event => navigateTabs(event, index)}
        >{label}</button>)}
      </div>
      <form id="auth-form" role="tabpanel" aria-labelledby={`auth-tab-${mode}`} aria-busy={busy}
        onSubmit={submit} onChange={() => setError("")} noValidate>
        {mode !== "guest" && <>
          <label className="auth-field">
            用户名
            <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={username} placeholder="3–16 位小写字母、数字或下划线" disabled={busy}
              required onChange={event => setUsername(event.target.value)} />
          </label>
          <div className="auth-field">
            <label htmlFor="auth-password">密码</label>
            <div className="auth-password">
              <input id="auth-password" name="password" type={visible ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password} placeholder="至少 6 位" disabled={busy} required
                onChange={event => setPassword(event.target.value)} />
              <button type="button" aria-label={visible ? "隐藏密码" : "显示密码"} aria-pressed={visible}
                disabled={busy} onClick={() => setVisible(value => !value)}><Icon name="eye" /></button>
            </div>
          </div>
        </>}
        {mode !== "login" && <>
          <label className="auth-field">
            <span>昵称 <small>选填</small></span>
            <input name="nickname" autoComplete="nickname" value={nickname} disabled={busy}
              placeholder={mode === "guest" ? "留空随机生成，最多 12 个字" : "留空使用用户名，最多 12 个字"}
              onChange={event => setNickname(event.target.value)} />
          </label>
          <fieldset className="auth-avatars" disabled={busy}>
            <legend>选择头像</legend>
            <div>
              {AVATARS.map(id => <label key={id} title={avatarNames[id]}>
                <input type="radio" name="avatar" value={id} checked={avatar === id}
                  aria-label={avatarNames[id]} onChange={() => setAvatar(id)} />
                <Avatar id={id} size={33} ring={avatar === id} />
                {avatar === id && <Icon name="check" size={14} />}
              </label>)}
            </div>
          </fieldset>
        </>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn--primary auth-submit" disabled={busy}>
          <Icon name={busy ? "refresh" : "play"} size={18} />
          {busy ? "正在进入…" : mode === "login" ? "登录" : mode === "register" ? "注册并登录" : "游客进入"}
        </button>
      </form>
    </section>
  </main>;
}
