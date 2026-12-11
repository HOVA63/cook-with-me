"use client";

import { createContext, useContext } from "react";
import type { Timers } from "./use-timers";

export type Stage = "pantry" | "outline" | "cook" | "done";

export interface IngredientInfo {
  name: string;
  amount: string;
  optional: boolean;
  swap?: string;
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
  timers: Timers;
  startTimer: (index: number, seconds: number) => void;
  pauseTimer: (index: number) => void;
  resetTimer: (index: number, seconds: number) => void;
  addTime: (index: number, seconds: number, fallbackTotal: number) => void;
}

const noop = () => {};

/** Used when a component is drawn outside a CookFlow, so it still renders statically. */
const fallback: CookContextValue = {
  stage: "pantry",
  have: new Set(),
  toggleHave: noop,
  setHave: noop,
  ingredients: [],
  stepIndex: 0,
  stepCount: 1,
  timers: {},
  startTimer: noop,
  pauseTimer: noop,
  resetTimer: noop,
  addTime: noop,
};

export const CookContext = createContext<CookContextValue>(fallback);

export function useCook(): CookContextValue {
  return useContext(CookContext);
}

/** Lets the host pre-tick ingredients, e.g. after "rework the recipe with what I have". */
export const SeedContext = createContext<{ have: string[] }>({ have: [] });
