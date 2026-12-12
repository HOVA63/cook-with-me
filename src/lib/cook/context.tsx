"use client";

import { createContext, useContext } from "react";
import type { Timers } from "./use-timers";

export type Stage = "recipe" | "pantry" | "outline" | "cook" | "done";

export interface IngredientInfo {
  name: string;
  amount: string;
  amountValue?: number;
  unit?: string;
  optional: boolean;
  swap?: string;
}

export interface SavedSession {
  program: string;
  stage: Exclude<Stage, "done">;
  stepIndex: number;
  have: string[];
  timers: Timers;
  recipeTitle: string;
  savedAt: number;
}

export type SessionSnapshot = Omit<SavedSession, "program" | "savedAt">;

export interface SessionContextValue {
  initialSession: SavedSession | null;
  savedSession: SavedSession | null;
  canSave: boolean;
  saveSession: (snapshot: SessionSnapshot) => void;
  clearSession: () => void;
}

/**
 * Everything CookFlow shares with the components the model draws inside it
 * (Pantry, Ingredient, Step): what the cook has, which step they are on, the timers.
 */
export interface CookContextValue {
  stage: Stage;
  /** Normalised names of ingredients the cook ticked as "I have this". */
  have: ReadonlySet<string>;
  toggleHave: (name: string) => void;
  setHave: (names: string[]) => void;
  ingredients: IngredientInfo[];
  stepIndex: number;
  stepCount: number;
  nextStepTitle: string | null;
  baseServings: number;
  servings: number;
  setServings: (servings: number) => void;
  assumeBasics: boolean;
  setAssumeBasics: (enabled: boolean) => void;
  timers: Timers;
  startTimer: (index: number, seconds: number) => void;
  pauseTimer: (index: number) => void;
  resetTimer: (index: number, seconds: number) => void;
  addTime: (index: number, seconds: number, fallbackTotal: number) => void;
  dismissTimerAlarm: (index: number) => void;
}

const noop = () => {};

export const SessionContext = createContext<SessionContextValue>({
  initialSession: null,
  savedSession: null,
  canSave: false,
  saveSession: noop,
  clearSession: noop,
});

/** Used when a component is drawn outside a CookFlow, so it still renders statically. */
const fallback: CookContextValue = {
  stage: "recipe",
  have: new Set(),
  toggleHave: noop,
  setHave: noop,
  ingredients: [],
  stepIndex: 0,
  stepCount: 1,
  nextStepTitle: null,
  baseServings: 1,
  servings: 1,
  setServings: noop,
  assumeBasics: false,
  setAssumeBasics: noop,
  timers: {},
  startTimer: noop,
  pauseTimer: noop,
  resetTimer: noop,
  addTime: noop,
  dismissTimerAlarm: noop,
};

export const CookContext = createContext<CookContextValue>(fallback);

export function useCook(): CookContextValue {
  return useContext(CookContext);
}

/** Lets the host pre-tick ingredients, e.g. after "rework the recipe with what I have". */
export const SeedContext = createContext<{ have: string[] }>({ have: [] });
