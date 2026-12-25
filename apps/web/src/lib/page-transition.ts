import { useSyncExternalStore } from "react";

const COVER_MS = 150;
const REDUCED_COVER_MS = 70;
const listeners = new Set<() => void>();

let active = false;
let pending: (() => void)[] = [];

const notify = () => {
  for (const listener of listeners) listener();
};

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const finish = () => {
  const actions = pending;
  pending = [];
  for (const apply of actions) apply();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (pending.length > 0) {
        finish();
        return;
      }
      active = false;
      notify();
    }),
  );
};

export const runPageTransition = (apply: () => void) => {
  pending.push(apply);
  if (active) return;
  active = true;
  notify();
  setTimeout(() => requestAnimationFrame(finish), prefersReducedMotion() ? REDUCED_COVER_MS : COVER_MS);
};

export const usePageTransitionActive = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => active,
  );
