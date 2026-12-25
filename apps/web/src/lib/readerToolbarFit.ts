import { useLayoutEffect, useRef, useState } from 'react';

export type ReaderToolbarDensity = 0 | 1 | 2 | 3;

const CLUSTER_GAP_PX = 8;
const MAX_DENSITY: ReaderToolbarDensity = 3;

function clustersCollide(left: HTMLElement, right: HTMLElement): boolean {
  const leftRect = left.getBoundingClientRect();
  const rightRect = right.getBoundingClientRect();
  return leftRect.right > rightRect.left - 2;
}

export function useReaderToolbarFit(enabled: boolean, resetKey: string) {
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const leftClusterRef = useRef<HTMLDivElement | null>(null);
  const rightClusterRef = useRef<HTMLDivElement | null>(null);
  const [density, setDensity] = useState<ReaderToolbarDensity>(0);
  const neededByDensityRef = useRef<number[]>([0, 0, 0, 0]);
  const lastWidthRef = useRef(0);
  const appliedResetKeyRef = useRef(resetKey);

  useLayoutEffect(() => {
    if (!enabled) {
      neededByDensityRef.current = [0, 0, 0, 0];
      lastWidthRef.current = 0;
      appliedResetKeyRef.current = resetKey;
      setDensity(0);
      return;
    }

    if (appliedResetKeyRef.current !== resetKey) {
      appliedResetKeyRef.current = resetKey;
      neededByDensityRef.current = [0, 0, 0, 0];
      lastWidthRef.current = 0;
      if (density !== 0) {
        setDensity(0);
        return;
      }
    }

    const toolbar = toolbarRef.current;
    const left = leftClusterRef.current;
    const right = rightClusterRef.current;
    if (!toolbar || !left || !right) {
      return;
    }

    const fit = () => {
      const width = toolbar.clientWidth;
      if (width <= 0) {
        return;
      }

      const needed = left.offsetWidth + right.offsetWidth + CLUSTER_GAP_PX;
      neededByDensityRef.current[density] = needed;
      const grew = width > lastWidthRef.current + 1;
      lastWidthRef.current = width;

      const overflowing = needed > width + 1 || clustersCollide(left, right);
      if (overflowing && density < MAX_DENSITY) {
        setDensity((prev) => Math.min(MAX_DENSITY, prev + 1) as ReaderToolbarDensity);
        return;
      }

      if (!overflowing && density > 0 && grew) {
        const previousNeeded = neededByDensityRef.current[density - 1] ?? 0;
        if (previousNeeded === 0 || previousNeeded <= width) {
          setDensity((prev) => Math.max(0, prev - 1) as ReaderToolbarDensity);
        }
      }
    };

    fit();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(fit);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [density, enabled, resetKey]);

  return {
    toolbarRef,
    leftClusterRef,
    rightClusterRef,
    hideEta: density >= 1,
    shortModeLabel: density >= 2,
    iconActionLabels: density >= 3,
  };
}
