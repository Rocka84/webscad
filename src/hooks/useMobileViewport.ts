import { useEffect, useRef, useState } from 'react';

export interface ViewportMetrics {
  viewportHeight: number;
  viewportWidth: number;
  offsetTop: number;
  scale: number;
  windowInnerHeight: number;
  isTouchDevice: boolean;
  isEditableFocused: boolean;
}

export interface KeyboardBaselineState {
  lastWidth: number;
  maxHeightForWidth: number;
}

export interface KeyboardComputationResult {
  isKeyboardOpen: boolean;
  appHeightPx: number;
  offsetTopPx: number;
  nextBaseline: KeyboardBaselineState;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'radio',
  'submit',
  'reset',
  'file',
  'range',
  'color',
  'image',
  'hidden'
]);

const KEYBOARD_HEIGHT_THRESHOLD_PX = 120;

/**
 * Returns true if the focused DOM element can open an on-screen keyboard.
 */
export function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tagName = el.tagName?.toUpperCase() || '';
  if (tagName === 'TEXTAREA' || tagName === 'SELECT') return true;
  if (tagName === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return Boolean((el as HTMLElement).isContentEditable);
}

/**
 * Derives visible app height, vertical offset, and soft-keyboard state from viewport metrics.
 */
export function computeKeyboardState(
  metrics: ViewportMetrics,
  prev: KeyboardBaselineState
): KeyboardComputationResult {
  const widthChanged =
    prev.lastWidth === 0 || Math.abs(metrics.viewportWidth - prev.lastWidth) > 20;
  const currentMax = Math.max(metrics.viewportHeight, metrics.windowInnerHeight);
  const maxHeightForWidth = widthChanged
    ? currentMax
    : Math.max(prev.maxHeightForWidth, currentMax);

  const nextBaseline: KeyboardBaselineState = {
    lastWidth: widthChanged ? metrics.viewportWidth : prev.lastWidth,
    maxHeightForWidth
  };

  const isPinchZoomed = metrics.scale > 1.02;
  const heightDrop = maxHeightForWidth - metrics.viewportHeight;
  const visualVsLayoutDrop = metrics.windowInnerHeight - metrics.viewportHeight;

  const isKeyboardOpen =
    !isPinchZoomed &&
    metrics.isTouchDevice &&
    (visualVsLayoutDrop > KEYBOARD_HEIGHT_THRESHOLD_PX ||
      (heightDrop > KEYBOARD_HEIGHT_THRESHOLD_PX && metrics.isEditableFocused));

  const appHeightPx = Math.max(
    100,
    Math.round(isPinchZoomed ? metrics.windowInnerHeight : metrics.viewportHeight)
  );
  const offsetTopPx = isPinchZoomed ? 0 : Math.max(0, Math.round(metrics.offsetTop));

  return {
    isKeyboardOpen,
    appHeightPx,
    offsetTopPx,
    nextBaseline
  };
}

/**
 * Syncs `--app-height` and `--app-offset-top` CSS variables with the visual viewport
 * and reports whether a mobile on-screen keyboard is currently covering part of the screen.
 */
export function useMobileViewport(): { isKeyboardOpen: boolean } {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const baselineRef = useRef<KeyboardBaselineState>({
    lastWidth: 0,
    maxHeightForWidth: 0
  });
  const lastCssHeightRef = useRef<number | null>(null);
  const lastCssOffsetRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    let rafId: number | null = null;

    const sync = () => {
      const vv = window.visualViewport;
      const metrics: ViewportMetrics = {
        viewportHeight: vv?.height ?? window.innerHeight,
        viewportWidth: vv?.width ?? window.innerWidth,
        offsetTop: vv?.offsetTop ?? 0,
        scale: vv?.scale ?? 1,
        windowInnerHeight: window.innerHeight,
        isTouchDevice: window.matchMedia?.('(pointer: coarse)').matches ?? false,
        isEditableFocused: isEditableElement(document.activeElement)
      };

      const result = computeKeyboardState(metrics, baselineRef.current);
      baselineRef.current = result.nextBaseline;

      if (lastCssHeightRef.current !== result.appHeightPx) {
        lastCssHeightRef.current = result.appHeightPx;
        document.documentElement.style.setProperty('--app-height', `${result.appHeightPx}px`);
      }
      if (lastCssOffsetRef.current !== result.offsetTopPx) {
        lastCssOffsetRef.current = result.offsetTopPx;
        document.documentElement.style.setProperty('--app-offset-top', `${result.offsetTopPx}px`);
      }

      if (result.offsetTopPx === 0 && (window.scrollY !== 0 || window.scrollX !== 0)) {
        window.scrollTo(0, 0);
      }

      setIsKeyboardOpen((prev) => (prev !== result.isKeyboardOpen ? result.isKeyboardOpen : prev));
    };

    const handleFocusIn = () => {
      sync();
    };

    const handleFocusOut = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        sync();
      });
    };

    sync();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  return { isKeyboardOpen };
}
