import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, GameSession, UserProfile } from "@shared/types";
import { createRoomSocket, type RoomSocket } from "../lib/socket";

type Snapshot = Omit<GameSession, "send" | "clearError">;
const emptySession: Snapshot = {
  state: null,
  hand: [],
  seat: -1,
  connected: false,
  error: null,
  events: [],
  eventSeq: 0,
  clockOffset: 0,
  hintCards: null
};

export function useGameSession(
  room: string | null,
  user: UserProfile | null,
  onClosed?: (reason: string) => void
): GameSession {
  const [snapshot, setSnapshot] = useState(emptySession);
  const socket = useRef<RoomSocket | null>(null);
  const errorTimer = useRef<ReturnType<typeof setTimeout>>();
  const handleClosed = useRef(onClosed);
  const userId = user?.id;
  const avatar = user?.avatar;

  useEffect(() => { handleClosed.current = onClosed; }, [onClosed]);

  const send = useCallback((message: ClientMessage) => socket.current?.send(message), []);
  const clearError = useCallback(() => {
    clearTimeout(errorTimer.current);
    setSnapshot(current => ({ ...current, error: null }));
  }, []);

  useEffect(() => {
    setSnapshot(emptySession);
    if (!room || userId === undefined || avatar === undefined) return;

    socket.current = createRoomSocket({
      room,
      avatar,
      onState({ state, hand, seat, events }) {
        const clockOffset = state.serverTime - Date.now();
        setSnapshot(current => ({
          ...current, state, hand, seat, clockOffset, hintCards: null,
          events: events.length ? events : current.events,
          eventSeq: current.eventSeq + (events.length ? 1 : 0)
        }));
      },
      onHint: hintCards => setSnapshot(current => ({ ...current, hintCards })),
      onStatus: connected => setSnapshot(current => ({ ...current, connected })),
      onError(error) {
        clearTimeout(errorTimer.current);
        setSnapshot(current => ({ ...current, error }));
        errorTimer.current = setTimeout(clearError, 2500);
      },
      onClosed: reason => handleClosed.current?.(reason)
    });
    return () => {
      clearTimeout(errorTimer.current);
      socket.current?.close();
      socket.current = null;
    };
  }, [room, userId, avatar, clearError]);

  return { ...(room && user ? snapshot : emptySession), send, clearError };
}
