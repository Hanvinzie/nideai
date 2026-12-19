"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

const MOBILE_MEDIA_QUERY = "(max-width: 1023px)";
const KEYBOARD_HEIGHT_THRESHOLD_PX = 120;

export type MobileViewportState = {
  isKeyboardOpen: boolean;
  height: number | null;
  offsetTop: number;
};

/**
 * Syncs mobile visualViewport dimensions to CSS custom properties (--vvh, --vv-offset-top)
 * on the target container using requestAnimationFrame for smooth 60fps keyboard tracking
 * on iOS Safari and Android Chrome. Safe no-op on SSR and desktop (>= 1024px).
 */
export function useMobileViewport(
  containerRef: RefObject<HTMLElement | null>,
): MobileViewportState {
  const [state, setState] = useState<MobileViewportState>({
    isKeyboardOpen: false,
    height: null,
    offsetTop: 0,
  });

  const baselineHeightRef = useRef<number>(0);
  const lastWidthRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const isKeyboardOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
    const vv = window.visualViewport;

    const clearCssVars = () => {
      const el = containerRef.current;
      if (!el) return;
      el.style.removeProperty("--vvh");
      el.style.removeProperty("--vv-offset-top");
    };

    const syncViewport = () => {
      rafIdRef.current = null;

      if (!mediaQuery.matches) {
        clearCssVars();
        baselineHeightRef.current = 0;
        lastWidthRef.current = window.innerWidth;
        if (isKeyboardOpenRef.current) {
          isKeyboardOpenRef.current = false;
          setState({ isKeyboardOpen: false, height: null, offsetTop: 0 });
        }
        return;
      }

      const innerWidth = window.innerWidth;
      const innerHeight = window.innerHeight;
      const currentHeight = vv ? vv.height : innerHeight;
      const currentOffsetTop = vv ? vv.offsetTop : 0;

      // Reset baseline when orientation or width changes, or when viewport grows taller.
      if (
        lastWidthRef.current !== innerWidth ||
        baselineHeightRef.current === 0 ||
        innerHeight > baselineHeightRef.current ||
        currentHeight > baselineHeightRef.current
      ) {
        baselineHeightRef.current = Math.max(innerHeight, currentHeight);
        lastWidthRef.current = innerWidth;
      }

      const roundedHeight = Math.round(currentHeight);
      const roundedOffsetTop = Math.round(Math.max(0, currentOffsetTop));
      const heightShrink = Math.max(
        innerHeight - currentHeight,
        baselineHeightRef.current - currentHeight,
      );
      const nextKeyboardOpen = heightShrink > KEYBOARD_HEIGHT_THRESHOLD_PX;

      const el = containerRef.current;
      if (el) {
        el.style.setProperty("--vvh", `${roundedHeight}px`);
        el.style.setProperty("--vv-offset-top", `${roundedOffsetTop}px`);
      }

      if (isKeyboardOpenRef.current !== nextKeyboardOpen) {
        isKeyboardOpenRef.current = nextKeyboardOpen;
        setState({
          isKeyboardOpen: nextKeyboardOpen,
          height: roundedHeight,
          offsetTop: roundedOffsetTop,
        });
      }
    };

    const scheduleSync = () => {
      if (rafIdRef.current !== null) {
        return;
      }
      rafIdRef.current = window.requestAnimationFrame(syncViewport);
    };

    // Initial sync
    syncViewport();

    if (vv) {
      vv.addEventListener("resize", scheduleSync);
      vv.addEventListener("scroll", scheduleSync);
    }
    window.addEventListener("resize", scheduleSync);
    window.addEventListener("orientationchange", scheduleSync);
    mediaQuery.addEventListener("change", scheduleSync);

    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (vv) {
        vv.removeEventListener("resize", scheduleSync);
        vv.removeEventListener("scroll", scheduleSync);
      }
      window.removeEventListener("resize", scheduleSync);
      window.removeEventListener("orientationchange", scheduleSync);
      mediaQuery.removeEventListener("change", scheduleSync);
      clearCssVars();
    };
  }, [containerRef]);

  return state;
}
