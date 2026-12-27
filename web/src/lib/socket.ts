import type { ClientMessage, ServerMessage } from "@shared/types";
import { buildWsUrl } from "./auth-fetch";

export interface RoomSocketOptions {
  room: string;
  avatar: string;
  onState: (message: Extract<ServerMessage, { t: "state" }>) => void;
  onHint: (cards: string[] | null) => void;
  onError: (message: string) => void;
  onClosed: (reason: string) => void;
  onStatus: (connected: boolean) => void;
}

export interface RoomSocket {
  send: (message: ClientMessage) => void;
  close: () => void;
}

const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 8000];
const QUEUE_LIMIT = 20;

export function createRoomSocket(opts: RoomSocketOptions): RoomSocket {
  const queue: string[] = [];
  let socket: WebSocket | null = null;
  let stopped = false;
  let attempts = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  function disconnect() {
    clearInterval(heartbeat);
    const previous = socket;
    socket = null;
    if (previous && previous.readyState < WebSocket.CLOSING) previous.close();
  }

  function close() {
    if (stopped) return;
    stopped = true;
    clearTimeout(retry);
    queue.length = 0;
    disconnect();
  }

  function reconnect() {
    disconnect();
    opts.onStatus(false);
    if (stopped) return;
    if (attempts >= BACKOFF_MS.length) {
      close();
      opts.onClosed("无法连接牌桌，请检查网络和房间号后重试");
      return;
    }
    retry = setTimeout(connect, BACKOFF_MS[attempts++]);
  }

  function flush() {
    while (queue.length && socket?.readyState === WebSocket.OPEN) {
      try {
        socket.send(queue[0]);
        queue.shift();
      } catch {
        reconnect();
        break;
      }
    }
  }

  function send(message: ClientMessage) {
    if (stopped) return;
    queue.push(JSON.stringify(message));
    if (queue.length > QUEUE_LIMIT) queue.shift();
    flush();
  }

  function receive(data: string) {
    let message: ServerMessage;
    try {
      message = JSON.parse(data);
    } catch {
      opts.onError("无法读取牌桌消息");
      return;
    }
    switch (message?.t) {
      case "state":
        opts.onState(message);
        break;
      case "hint":
        opts.onHint(message.cards);
        break;
      case "error":
        opts.onError(message.message);
        break;
      case "closed":
        close();
        opts.onStatus(false);
        opts.onClosed(message.reason);
        break;
      case "pong":
        break;
    }
  }

  function connect() {
    if (stopped) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(buildWsUrl(opts.room, opts.avatar));
    } catch {
      reconnect();
      return;
    }
    socket = ws;
    // Ignore delayed events from an old connection, including close after error.
    ws.onclose = ws.onerror = () => {
      if (socket === ws) reconnect();
    };
    ws.onmessage = event => {
      if (socket === ws) receive(event.data);
    };
    ws.onopen = () => {
      if (socket !== ws) return;
      attempts = 0;
      heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) send({ t: "ping" });
      }, 25_000);
      flush();
      if (socket === ws) opts.onStatus(true);
    };
  }

  connect();
  return { send, close };
}
