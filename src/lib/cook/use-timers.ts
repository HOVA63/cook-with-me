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
  alarmDismissed?: boolean;
}

export type Timers = Record<number, TimerState>;

/** One timer per step. Several can run at once; a ring plays when one finishes. */
export function useTimers(initialTimers: Timers = {}) {
  const [timers, setTimers] = useState<Timers>(() => {
    const restored: Timers = {};
    const now = Date.now();
    for (const [key, timer] of Object.entries(initialTimers)) {
      if (timer.running && timer.endsAt !== null) {
        const remaining = Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
        restored[Number(key)] =
          remaining === 0
            ? { ...timer, remaining: 0, running: false, endsAt: null, done: true, alarmDismissed: false }
            : { ...timer, remaining };
      } else {
        restored[Number(key)] = timer;
      }
    }
    return restored;
  });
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
      for (const [key, t] of Object.entries(prev)) {
        if (!t.running || t.endsAt == null) continue;
        const remaining = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
        if (remaining === t.remaining) continue;
        next = next ?? { ...prev };
        if (remaining <= 0) {
          next[Number(key)] = { ...t, remaining: 0, running: false, endsAt: null, done: true, alarmDismissed: false };
        } else {
          next[Number(key)] = { ...t, remaining };
        }
      }
      if (next) setTimers(next);
    }, 250);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  const activeAlarms = Object.entries(timers)
    .filter(([, timer]) => timer.done && !timer.alarmDismissed)
    .map(([index]) => index)
    .join(",");

  useEffect(() => {
    if (!activeAlarms) return;
    const previousTitle = document.title;
    let titleFlashed = false;
    let soundTicks = 0;
    const updateTitle = () => {
      if (!document.hidden) {
        document.title = previousTitle;
        titleFlashed = false;
        return;
      }
      titleFlashed = !titleFlashed;
      document.title = titleFlashed ? "⏰ Timer finished!" : previousTitle;
    };
    const onVisibilityChange = () => updateTitle();
    const titleInterval = window.setInterval(updateTitle, 700);
    const soundInterval = window.setInterval(() => {
      soundTicks += 1;
      if (soundTicks % 4 === 0) playAlarm();
    }, 750);
    document.addEventListener("visibilitychange", onVisibilityChange);
    playAlarm();
    updateTitle();
    return () => {
      window.clearInterval(titleInterval);
      window.clearInterval(soundInterval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.title = previousTitle;
    };
  }, [activeAlarms]);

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

  const dismissAlarm = useCallback((index: number) => {
    setTimers((prev) => {
      const cur = prev[index];
      if (!cur?.done || cur.alarmDismissed) return prev;
      return { ...prev, [index]: { ...cur, alarmDismissed: true } };
    });
  }, []);

  return { timers, start, pause, reset, addTime, dismissAlarm };
}
