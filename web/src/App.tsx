import { useCallback, useEffect, useState } from "react";
import type { UserProfile } from "@shared/types";
import { LoadingScreen } from "./components/LoadingScreen";
import { Toast } from "./components/Toast";
import { Icon } from "./components/Icon";
import { createMockSession, MOCK_STATES, mockUser } from "./dev/mockState";
import { useGameSession } from "./hooks/useGameSession";
import { me, parseRoomCode } from "./lib/api";
import { clearSession, getStoredUser } from "./lib/auth-fetch";
import { AuthScreen } from "./screens/AuthScreen";
import { GameScreen } from "./screens/GameScreen";
import { LobbyScreen } from "./screens/LobbyScreen";

function invitedRoom() {
  const params = new URLSearchParams(window.location.search);
  return parseRoomCode(params.get("r")) ?? parseRoomCode(params.get("room"));
}

function OnlineApp() {
  const [user, setUser] = useState<UserProfile | null>(getStoredUser);
  const [checking, setChecking] = useState(!!user);
  const [roomCode, setRoomCode] = useState(invitedRoom);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!checking) return;
    let active = true;
    me().then(profile => {
      if (active) setUser(profile);
    }).catch(() => {
      if (!active) return;
      clearSession();
      setUser(null);
    }).finally(() => {
      if (active) setChecking(false);
    });
    return () => { active = false; };
  }, [checking]);

  const changeRoom = useCallback((code: string | null) => {
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    if (code) url.searchParams.set("r", code);
    else url.searchParams.delete("r");
    window.history.replaceState(window.history.state, "", url);
    setRoomCode(code);
    setNotice(null);
  }, []);

  const logout = useCallback(() => {
    setUser(null);
    changeRoom(null);
  }, [changeRoom]);

  const session = useGameSession(checking ? null : roomCode, user, reason => {
    changeRoom(null);
    setNotice(reason);
  });

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function leave() {
    session.send({ t: "leave" });
    changeRoom(null);
  }

  if (checking) return <LoadingScreen text="正在验证登录信息…" />;
  if (!user) return <AuthScreen initialCode={roomCode} onLogin={setUser} />;
  if (!roomCode) return <>
    <LobbyScreen user={user} onEnter={changeRoom} onLogout={logout} onUserChange={setUser} />
    <Toast message={notice} />
  </>;
  if (!session.state) return <>
    <LoadingScreen />
    <button className="btn btn--ghost room-cancel" onClick={leave}><Icon name="back" />返回大厅</button>
    <Toast message={session.error} />
  </>;
  return <GameScreen session={session} user={user} onLeave={leave} />;
}

export default function App() {
  const [preview, setPreview] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("preview") !== "1") return null;
    const name = params.get("state") ?? "playing3";
    return createMockSession(Object.hasOwn(MOCK_STATES, name) ? name : "playing3");
  });
  function exitPreview() {
    const url = new URL(window.location.href);
    url.searchParams.delete("preview");
    url.searchParams.delete("state");
    window.history.replaceState(window.history.state, "", url);
    setPreview(null);
  }
  if (preview) return <GameScreen session={preview} user={mockUser} onLeave={exitPreview} />;
  return <OnlineApp />;
}
