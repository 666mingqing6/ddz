import { useEffect, useState } from "react";

export interface ViewportState {
  width: number;
  height: number;
  isLandscape: boolean;
  isCompact: boolean;
  isDesktop: boolean;
}

function readViewport(): ViewportState {
  const width = typeof window === "undefined" ? 1024 : window.innerWidth;
  const height = typeof window === "undefined" ? 768 : window.innerHeight;
  return {
    width,
    height,
    isLandscape: width > height,
    isCompact: width < 640 || height < 560,
    isDesktop: width >= 1024
  };
}

export function useViewport(): ViewportState {
  const [viewport, setViewport] = useState<ViewportState>(readViewport);

  useEffect(() => {
    const update = () => setViewport(readViewport());
    window.addEventListener("resize", update, { passive: true });
    window.addEventListener("orientationchange", update, { passive: true });
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);

  return viewport;
}
