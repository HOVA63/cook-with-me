"use client";

import { createParser, Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { SeedContext, SessionContext, type SavedSession, type SessionSnapshot } from "@/lib/cook/context";
import { appLibrary } from "@/lib/cook/library";
import { DEMO_PROGRAM, INTAKE_PROGRAM, loadingProgram, noticeProgram } from "@/lib/cook/programs";
import type { TimerState, Timers } from "@/lib/cook/use-timers";

/** Matches the marker the API appends after a mid-stream failure. */
const ERROR_MARK = "\u0000ERROR:";

type CookRequest =
  | { mode: "search"; query: string }
  | { mode: "paste"; text: string }
  | { mode: "adapt"; have: string[]; missing: string[]; previous: string }
  | { mode: "suggest"; have: string[] };

interface HostEvent {
  type: string;
  params?: Record<string, unknown>;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const SESSION_KEY = "cwm:session";
let cachedSessionText: string | null | undefined;
let cachedSession: SavedSession | null = null;
const sessionSubscribers = new Set<() => void>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStage(value: unknown): value is SavedSession["stage"] {
  return value === "recipe" || value === "pantry" || value === "outline" || value === "cook";
}

function isTimerState(value: unknown): value is TimerState {
  if (!isRecord(value)) return false;
  return (
    typeof value.total === "number" &&
    Number.isFinite(value.total) &&
    typeof value.remaining === "number" &&
    Number.isFinite(value.remaining) &&
    typeof value.running === "boolean" &&
    (value.endsAt === null || (typeof value.endsAt === "number" && Number.isFinite(value.endsAt))) &&
    (!value.running || typeof value.endsAt === "number") &&
    typeof value.done === "boolean" &&
    (value.alarmDismissed === undefined || typeof value.alarmDismissed === "boolean")
  );
}

function isTimers(value: unknown): value is Timers {
  return (
    isRecord(value) &&
    Object.entries(value).every(([index, timer]) => /^\d+$/.test(index) && isTimerState(timer))
  );
}

function isSavedSession(value: unknown): value is SavedSession {
  return (
    isRecord(value) &&
    typeof value.program === "string" &&
    value.program.length > 0 &&
    isStage(value.stage) &&
    typeof value.stepIndex === "number" &&
    Number.isInteger(value.stepIndex) &&
    value.stepIndex >= 0 &&
    Array.isArray(value.have) &&
    value.have.every((name) => typeof name === "string") &&
    isTimers(value.timers) &&
    typeof value.recipeTitle === "string" &&
    value.recipeTitle.length > 0 &&
    typeof value.savedAt === "number" &&
    Number.isFinite(value.savedAt)
  );
}

function getSavedSessionSnapshot(): SavedSession | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(SESSION_KEY);
    if (stored === cachedSessionText) return cachedSession;
    cachedSessionText = stored;
    cachedSession = null;
    if (!stored) return cachedSession;

    const parsed: unknown = JSON.parse(stored);
    if (isSavedSession(parsed)) cachedSession = parsed;
    else console.warn("Ignoring an invalid saved cooking session.");
    return cachedSession;
  } catch (error) {
    console.error("Could not read the saved cooking session.", error);
    return null;
  }
}

function subscribeToSavedSession(onChange: () => void) {
  const onStorage = () => {
    cachedSessionText = undefined;
    onChange();
  };
  sessionSubscribers.add(onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    sessionSubscribers.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function notifySessionSubscribers() {
  sessionSubscribers.forEach((onChange) => onChange());
}

function writeSavedSession(session: SavedSession) {
  try {
    const serialized = JSON.stringify(session);
    window.localStorage.setItem(SESSION_KEY, serialized);
    cachedSessionText = serialized;
    cachedSession = session;
    notifySessionSubscribers();
  } catch (error) {
    console.error("Could not save the cooking session.", error);
  }
}

function removeSavedSession() {
  try {
    window.localStorage.removeItem(SESSION_KEY);
    cachedSessionText = null;
    cachedSession = null;
    notifySessionSubscribers();
  } catch (error) {
    console.error("Could not clear the saved cooking session.", error);
  }
}

export default function CookApp() {
  // The landing screen, the loader and every error are OpenUI programs too: OpenUI draws every screen.
  const [program, setProgram] = useState(INTAKE_PROGRAM);
  const [streaming, setStreaming] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [seed, setSeed] = useState<string[]>([]);
  const savedSession = useSyncExternalStore(subscribeToSavedSession, getSavedSessionSnapshot, () => null);
  const current = useRef("");
  const abort = useRef<AbortController | null>(null);

  const saveSession = useCallback(
    (snapshot: SessionSnapshot) => {
      const saved: SavedSession = { ...snapshot, program, savedAt: Date.now() };
      writeSavedSession(saved);
    },
    [program],
  );

  const clearSession = useCallback(() => {
    removeSavedSession();
  }, []);

  const parser = useMemo(() => createParser(appLibrary.toJSONSchema(), "CookFlow"), []);
  const isUsable = useCallback(
    (text: string) => {
      const result = parser.parse(text);
      return (
        result.root !== null &&
        (result.root.typeName === "CookFlow" || result.root.typeName === "DishIdeas") &&
        result.meta.errors.length === 0
      );
    },
    [parser],
  );

  const show = useCallback((next: string, fresh = true) => {
    setProgram(next);
    if (fresh) setGeneration((g) => g + 1);
  }, []);

  const run = useCallback(
    async (request: CookRequest, message: string, hint: string, keepHave: string[] = []) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;

      setSeed(keepHave);
      setStreaming(true);
      show(loadingProgram(message, hint));

      let text = "";
      let started = false;
      try {
        const res = await fetch("/api/cook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(data?.error?.message || `The server answered ${res.status}.`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
          const marked = text.indexOf(ERROR_MARK);
          if (marked >= 0) break;
          // Keep the loader up until the root line has arrived, then stream the real screen in.
          if (!started && /root\s*=\s*CookFlow\(/.test(text)) {
            started = true;
            setGeneration((g) => g + 1);
          }
          if (started) setProgram(text);
        }
        text += decoder.decode();

        const marked = text.indexOf(ERROR_MARK);
        if (marked >= 0) throw new Error(text.slice(marked + ERROR_MARK.length).trim() || "The recipe could not be generated.");

        setStreaming(false);
        if (!isUsable(text)) {
          show(
            noticeProgram("That recipe didn't come out right", "The kitchen got confused. Give it another go, or try a slightly different dish.", "Try again"),
          );
          return;
        }
        current.current = text;
        setProgram(text);
      } catch (error) {
        if (controller.signal.aborted) return;
        setStreaming(false);
        show(noticeProgram("Couldn't get that recipe", error instanceof Error ? error.message : "Something went wrong.", "Back to start"));
      }
    },
    [isUsable, show],
  );

  useEffect(() => () => abort.current?.abort(), []);

  const onAction = useCallback(
    (event: HostEvent) => {
      const p = event.params ?? {};
      switch (event.type) {
        case "find_recipe": {
          const query = typeof p.query === "string" ? p.query : "";
          if (query) void run({ mode: "search", query }, `Finding a recipe for ${query}`, "Reading a few good versions and writing yours.");
          break;
        }
        case "parse_recipe": {
          const text = typeof p.text === "string" ? p.text : "";
          if (text) void run({ mode: "paste", text }, "Reading your recipe", "Splitting it into ingredients and steps.");
          break;
        }
        case "suggest_dishes": {
          const have = strings(p.have);
          if (have.length) void run({ mode: "suggest", have }, "Looking in your fridge", "Finding a few dishes from what you have.");
          break;
        }
        case "adapt_recipe": {
          if (!current.current) {
            // A sample recipe has no model behind it to rework.
            show(noticeProgram("Reworking needs a live recipe", "The sample is fixed. Search for a dish or paste a recipe and I can rework it around what you have.", "Back to start"));
            break;
          }
          const have = strings(p.have);
          void run(
            { mode: "adapt", have, missing: strings(p.missing), previous: current.current },
            "Reworking it around your kitchen",
            "Swapping what you're missing for what you have.",
            have,
          );
          break;
        }
        case "demo":
          abort.current?.abort();
          current.current = "";
          setStreaming(false);
          setSeed([]);
          clearSession();
          show(DEMO_PROGRAM);
          break;
        case "restart":
          abort.current?.abort();
          current.current = "";
          setStreaming(false);
          setSeed([]);
          clearSession();
          show(INTAKE_PROGRAM);
          break;
        case "resume":
          if (!savedSession) break;
          if (!isUsable(savedSession.program)) {
            clearSession();
            show(noticeProgram("Couldn't resume that recipe", "The saved recipe is incomplete. Start a new one instead.", "Back to start"));
            break;
          }
          abort.current?.abort();
          current.current = savedSession.program === DEMO_PROGRAM ? "" : savedSession.program;
          setStreaming(false);
          setSeed(savedSession.have);
          show(savedSession.program);
          break;
        default:
          break;
      }
    },
    [clearSession, isUsable, run, savedSession, show],
  );

  const initialSession = savedSession?.program === program ? savedSession : null;
  const sessionContext = useMemo(
    () => ({
      initialSession,
      savedSession,
      canSave: !streaming,
      saveSession,
      clearSession,
    }),
    [initialSession, savedSession, streaming, saveSession, clearSession],
  );

  return (
    <SeedContext.Provider value={{ have: seed }}>
      <SessionContext.Provider value={sessionContext}>
        <Renderer
          key={generation}
          response={program}
          library={appLibrary}
          isStreaming={streaming}
          onAction={(event) => onAction(event as unknown as HostEvent)}
        />
      </SessionContext.Provider>
    </SeedContext.Provider>
  );
}
