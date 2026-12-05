export interface TourRect { left: number; top: number; width: number; height: number }
export interface TourSize { width: number; height: number }
export type TourSide = 'above' | 'below' | 'left' | 'right';
export interface TourPlacement extends TourRect {
  maxHeight: number;
  side: TourSide | 'center';
  /** Position along the panel edge facing the highlighted button. */
  arrowOffset: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** All coordinates are viewport coordinates. The target and bottom navigation remain uncovered. */
export function placeTourPanel(
  target: TourRect | null,
  viewport: TourSize,
  panel: TourSize,
  { bottomBoundary, mobile = viewport.width < 720 }: { bottomBoundary?: number; mobile?: boolean } = {},
): TourPlacement | null {
  const margin = 12;
  const gap = 16;
  const leftEdge = margin;
  const rightEdge = viewport.width - margin;
  const topEdge = margin;
  const bottomEdge = Math.min(viewport.height - margin, bottomBoundary === undefined ? Infinity : bottomBoundary - gap);
  const width = Math.min(320, rightEdge - leftEdge);
  const availableHeight = bottomEdge - topEdge;
  if (width <= 0 || availableHeight <= 0) return null;
  const desiredHeight = Math.min(Math.max(1, panel.height || 256), availableHeight);
  if (!target) return {
    left: clamp((viewport.width - width) / 2, leftEdge, rightEdge - width),
    top: topEdge + (availableHeight - desiredHeight) / 2,
    width, height: desiredHeight, maxHeight: availableHeight, side: 'center', arrowOffset: 0,
  };

  const targetRight = target.left + target.width;
  const targetBottom = target.top + target.height;
  const centerX = target.left + target.width / 2;
  const centerY = target.top + target.height / 2;
  const verticalOrder: TourSide[] = centerY > viewport.height / 2 ? ['above', 'below'] : ['below', 'above'];
  const order: TourSide[] = mobile ? [...verticalOrder, 'right', 'left'] : ['right', 'left', ...verticalOrder];
  const candidates = order.map(side => {
    const horizontalSpace = side === 'right' ? rightEdge - targetRight - gap : target.left - gap - leftEdge;
    const maxHeight = side === 'above' ? Math.min(target.top - gap, bottomEdge) - topEdge
      : side === 'below' ? bottomEdge - targetBottom - gap : availableHeight;
    if ((side === 'left' || side === 'right') && horizontalSpace < width) return null;
    if (maxHeight <= 0) return null;
    const height = Math.min(desiredHeight, maxHeight);
    const left = side === 'left' ? target.left - gap - width : side === 'right' ? targetRight + gap
      : clamp(centerX - width / 2, leftEdge, rightEdge - width);
    const top = side === 'above' ? Math.min(target.top - gap, bottomEdge) - height : side === 'below' ? targetBottom + gap
      : clamp(centerY - height / 2, topEdge, bottomEdge - height);
    const edgeLength = side === 'left' || side === 'right' ? height : width;
    const arrowOffset = clamp(side === 'left' || side === 'right' ? centerY - top : centerX - left,
      Math.min(24, edgeLength / 2), Math.max(edgeLength - 24, edgeLength / 2));
    return { left, top, width, height, maxHeight, side, arrowOffset };
  }).filter((candidate): candidate is Exclude<typeof candidate, null> => candidate !== null);
  // Prefer a full-size bubble. Short viewports use the largest adjacent region
  // with an internally scrollable panel, never a centered overlay of the target.
  return candidates.find(candidate => candidate.height >= desiredHeight)
    ?? candidates.sort((a, b) => b.height - a.height)[0] ?? null;
}
