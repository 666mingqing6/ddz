import type { SVGProps } from "react";

export type IconName = "back" | "music" | "musicOff" | "volume" | "volumeOff" | "logout" | "chat" | "chatOff" | "counter" | "coin" | "users" | "settings" | "refresh" | "close" | "check" | "copy" | "eye" | "play" | "pass" | "hint" | "robot";

const paths: Record<IconName, string> = {
  back: "M19 12H5m7 7-7-7 7-7",
  music: "M9 18V5l10-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3Zm10-2a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z",
  musicOff: "M4 4l16 16M9 18V7l10-2v7M9 18a3 3 0 1 1-3-3m13 1a3 3 0 1 1-3-3",
  volume: "M4 10v4h3l5 4V6L7 10H4Zm12 2a4 4 0 0 0-2-3m2 3a4 4 0 0 1-2 3m4-3a6 6 0 0 0-2-5m2 5a6 6 0 0 1-2 5",
  volumeOff: "M4 10v4h3l5 4V6L7 10H4Zm11-1 5 6m0-6-5 6",
  logout: "M10 5H5v14h5m5-4 3-3-3-3m3 3H9",
  chat: "M4 5h16v11H8l-4 4V5Zm4 5h.01M12 10h.01M16 10h.01",
  chatOff: "M4 5h16v11H8l-4 4V5Zm3 5 10 0M7 13h6",
  counter: "M5 4h14v16H5zM8 8h2v2H8m4-2h2v2h-2m4-2h1v2h-1M8 12h2v2H8m4 0h2v-2h-2m4 0h1v2h-1M8 16h2v2H8m4 0h2v-2h-2",
  coin: "M12 3c4.4 0 8 1.8 8 4s-3.6 4-8 4-8-1.8-8-4 3.6-4 8-4Zm-8 4v5c0 2.2 3.6 4 8 4s8-1.8 8-4V7M4 12v5c0 2.2 3.6 4 8 4s8-1.8 8-4v-5",
  users: "M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1m7-9a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7 1a3 3 0 1 0 0-6m4 14v-1a4 4 0 0 0-3-3.87",
  settings: "M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5Zm0-12v2m0 13v2M4.22 5.22l1.42 1.42m12.72 12.72 1.42 1.42M3 12h2m14 0h2M4.22 18.78l1.42-1.42M18.36 6.64l1.42-1.42",
  refresh: "M20 11a8 8 0 0 0-14.9-4L3 10m0-5v5h5m-5 1a8 8 0 0 0 14.9 4L21 14m0 5v-5h-5",
  close: "M5 5l14 14M19 5 5 19",
  check: "m5 12 4 4L19 6",
  copy: "M8 8h11v11H8zM5 16H4V4h12v1",
  eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  play: "M8 5v14l11-7L8 5Z",
  pass: "M4 12h16m-7-7 7 7-7 7",
  hint: "M12 3a6 6 0 0 0-3.6 10.8c.8.6 1.6 1.5 1.6 2.2h4c0-.7.8-1.6 1.6-2.2A6 6 0 0 0 12 3Zm-2 16h4m-3 2h2",
  robot: "M7 8h10a2 2 0 0 1 2 2v7H5v-7a2 2 0 0 1 2-2Zm5 0V5m-2-2h4M8 12h.01M16 12h.01M8 17v2h8v-2"
};

export function Icon({ name, size = 20, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name]} /></svg>;
}
