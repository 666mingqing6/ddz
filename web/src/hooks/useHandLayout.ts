import { useMemo } from "react";
import type { ViewportState } from "./useViewport";

export interface HandLayoutInput {
  containerWidth: number;
  count: number;
  viewport: Pick<ViewportState, "isLandscape" | "isCompact" | "isDesktop">;
}

export interface HandLayout {
  cardW: number;
  cardH: number;
  step: number;
  overlap: number;
  rows: 1 | 2;
  perRow: number;
  width: number;
}

export function calculateHandLayout({ containerWidth, count, viewport }: HandLayoutInput): HandLayout {
  const n = Math.max(0, count);
  const fallbackWidth = viewport.isDesktop ? 720 : viewport.isLandscape ? 560 : 340;
  const width = Math.max(120, containerWidth || fallbackWidth);
  const minStep = viewport.isDesktop ? 18 : 14;
  const preferred = viewport.isDesktop ? 72 : viewport.isLandscape ? 44 : viewport.isCompact ? 46 : 58;
  const minCard = viewport.isDesktop ? 48 : 36;
  const maxCard = viewport.isDesktop ? 76 : viewport.isLandscape ? 46 : viewport.isCompact ? 48 : 64;
  let cardW = Math.max(minCard, Math.min(maxCard, preferred));
  let rows: 1 | 2 = 1;
  let perRow = n;
  let step = n <= 1 ? cardW : Math.min(cardW * .72, (width - cardW) / Math.max(1, n - 1));

  if (n > 18 && step < minStep) {
    rows = 2;
    perRow = Math.ceil(n / 2);
    step = perRow <= 1 ? cardW : Math.min(cardW * .72, (width - cardW) / Math.max(1, perRow - 1));
  }
  if (step < minStep) {
    cardW = Math.max(minCard, Math.min(cardW, (width - minStep * Math.max(0, perRow - 1)) / Math.max(1, perRow)));
    step = perRow <= 1 ? cardW : Math.min(cardW * .72, (width - cardW) / Math.max(1, perRow - 1));
  }
  step = Math.max(minStep, step);
  const cardH = Math.round(cardW * 1.4);
  return {
    cardW: Math.round(cardW),
    cardH,
    step: Math.round(step * 10) / 10,
    overlap: Math.round((step - cardW) * 10) / 10,
    rows,
    perRow,
    width: Math.round(Math.min(width, cardW + Math.max(0, perRow - 1) * step))
  };
}

export function useHandLayout(input: HandLayoutInput): HandLayout {
  return useMemo(() => calculateHandLayout(input), [input.containerWidth, input.count, input.viewport.isLandscape, input.viewport.isCompact, input.viewport.isDesktop]);
}
