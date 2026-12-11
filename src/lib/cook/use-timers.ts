"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { playAlarm, unlockAudio } from "./audio";

export interface TimerState {
  /** Length the timer was last started or reset with, in seconds. */
  total: number;
  /** Seconds left. */
  remaining: number;
  running: boolean;
  /** Wall-clock time the timer finishes at while it runs, so a busy tab never drifts. */
  endsAt: number | null;
  done: boolean;
}

export type Timers = Record<number, TimerState>;

/** One timer per step. Several can run at once; a ring plays when one finishes. */
export function useTimers() {
  const [timers, setTimers] = useState<Timers>({});
  const ref = useRef<Timers>(timers);
  useEffect(() => {
    ref.current = timers;
  }, [timers]);

  const anyRunning = Object.values(timers).some((t) => t.running);

  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const prev = ref.current;
      let next: Timers | null = null;
      let rang = false;
      for (const [key, t] of Object.entries(prev)) {
        if (!t.running || t.endsAt == null) continue;
        const remaining = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
        if (remaining === t.remaining) continue;
        next = next ?? { ...prev };
        if (remaining <= 0) {
          next[Number(key)] = { ...t, remaining: 0, running: false, endsAt: null, done: true };
          rang = true;
        } else {
          next[Number(key)] = { ...t, remaining };
        }
      }
      if (next) setTimers(next);
      if (rang) playAlarm();
    }, 250);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  const start = useCallback((index: number, seconds: number) => {
    unlockAudio();
    setTimers((prev) => {
      const cur = prev[index];
      const remaining = cur && !cur.done && cur.remaining > 0 ? cur.remaining : seconds;
      const total = cur && !cur.done ? cur.total : seconds;
      return {
        ...prev,
        [index]: { total, remaining, running: true, endsAt: Date.now() + remaining * 1000, done: false },
      };
    });
  }, []);

  const pause = useCallback((index: number) => {
    setTimers((prev) => {
      const cur = prev[index];
      if (!cur || !cur.running) return prev;
      const remaining = cur.endsAt ? Math.max(0, Math.ceil((cur.endsAt - Date.now()) / 1000)) : cur.remaining;
      return { ...prev, [index]: { ...cur, remaining, running: false, endsAt: null } };
    });
  }, []);

  const reset = useCallback((index: number, seconds: number) => {
    setTimers((prev) => ({
      ...prev,
      [index]: { total: seconds, remaining: seconds, running: false, endsAt: null, done: false },
    }));
  }, []);

  const addTime = useCallback((index: number, seconds: number, fallbackTotal: number) => {
    setTimers((prev) => {
      const cur = prev[index];
      if (!cur) {
        const total = fallbackTotal + seconds;
        return { ...prev, [index]: { total, remaining: total, running: false, endsAt: null, done: false } };
      }
      const live = cur.running && cur.endsAt ? Math.max(0, Math.ceil((cur.endsAt - Date.now()) / 1000)) : cur.remaining;
      const remaining = live + seconds;
      return {
        ...prev,
        [index]: {
          ...cur,
          total: Math.max(cur.total, remaining),
          remaining,
          endsAt: cur.running ? Date.now() + remaining * 1000 : null,
          done: false,
        },
      };
    });
  }, []);

  return { timers, start, pause, reset, addTime };
}
