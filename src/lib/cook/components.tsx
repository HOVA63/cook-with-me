"use client";

import { defineComponent, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import Image from "next/image";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { z } from "zod";
import { CookContext, SeedContext, SessionContext, useCook, type IngredientInfo, type Stage } from "./context";
import { asArray, fmtClock, fmtDuration, norm, num, propsOf, str } from "./helpers";
import { TechniqueGuide, type Technique } from "./technique";
import { useTimers } from "./use-timers";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

const INGREDIENT_GROUPS: [string, RegExp][] = [
  ["Produce", /\b(onion|shallot|garlic|leek|scallion|spring onion|pepper|tomato|carrot|potato|yam|plantain|cabbage|spinach|lettuce|celery|cucumber|courgette|zucchini|mushroom|ginger|lemon|lime|parsley|coriander|cilantro|basil|mint|dill|thyme|rosemary|apple|banana)\b/i],
  ["Meat & seafood", /\b(chicken|beef|pork|lamb|turkey|bacon|sausage|fish|salmon|tuna|shrimp|prawn|crab|tofu)\b/i],
  ["Dairy & eggs", /\b(egg|milk|cream|butter|cheese|yogurt|yoghurt)\b/i],
  ["Pantry & spices", /\b(rice|pasta|noodle|flour|bread|oil|salt|sugar|spice|cumin|paprika|peppercorn|bean|lentil|stock|broth|vinegar|soy sauce|tomato paste|canned|tin)\b/i],
];

function ingredientGroup(name: string): string {
  return INGREDIENT_GROUPS.find(([, pattern]) => pattern.test(name))?.[0] ?? "Other";
}

function groupIngredientNodes(nodes: unknown[]) {
  const groups = new Map<string, unknown[]>();
  for (const node of nodes) {
    const name = str(propsOf(node).name);
    if (!name) continue;
    const group = ingredientGroup(name);
    const items = groups.get(group) ?? [];
    items.push(node);
    groups.set(group, items);
  }
  return [...groups].map(([name, items]) => ({ name, items }));
}

function isPantryStaple(name: string): boolean {
  return /\b(salt|oil|water)\b/i.test(name);
}

function formatAmount(amount: string, amountValue?: number, unit?: string, servings = 1, baseServings = 1): string {
  if (amountValue === undefined) return amount;
  const scaled = (amountValue * servings) / Math.max(1, baseServings);
  const value = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(scaled);
  return unit ? `${value} ${unit}` : value;
}

function useDishImage(title: string, enabled = true) {
  const [image, setImage] = useState<{ title: string; url: string | null; failed: boolean } | null>(null);
  const imageCacheKey = `cwm:image:${title.trim().toLowerCase()}`;
  const imageUrl = image?.title === title ? image.url : null;

  useEffect(() => {
    if (!enabled || !title.trim()) return;
    let active = true;
    const controller = new AbortController();
    const cacheImage = (url: string | null) => {
      try {
        sessionStorage.setItem(imageCacheKey, url ?? "");
      } catch {
        // The image still works when browser storage is unavailable.
      }
    };

    try {
      const cached = sessionStorage.getItem(imageCacheKey);
      if (cached !== null) {
        void Promise.resolve().then(() => {
          if (active) setImage({ title, url: cached || null, failed: !cached });
        });
        return () => {
          active = false;
          controller.abort();
        };
      }
    } catch {
      // Continue with the image request when browser storage is unavailable.
    }

    void fetch("/api/image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: title }),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const result = (await response.json()) as { url?: unknown };
        return typeof result.url === "string" ? result.url : null;
      })
      .then((url) => {
        if (!active) return;
        setImage({ title, url, failed: !url });
        cacheImage(url);
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setImage({ title, url: null, failed: true });
        cacheImage(null);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled, imageCacheKey, title]);

  const onImageError = useCallback(() => {
    setImage({ title, url: null, failed: true });
    try {
      sessionStorage.setItem(imageCacheKey, "");
    } catch {
      // The fallback does not depend on browser storage.
    }
  }, [imageCacheKey, title]);

  return {
    imageUrl,
    loading: enabled && (!image || image.title !== title || (!image.url && !image.failed)),
    onImageError,
  };
}

/* -------------------------------------------------------------------------- */
/*  Recipe                                                                    */
/* -------------------------------------------------------------------------- */

export const Recipe = defineComponent({
  name: "Recipe",
  description:
    "The recipe's title card: name, one-line pitch, servings, total time as text like '35 min', difficulty, one emoji for the dish, and estimated per-serving calories (kcal), carbs (g), protein (g), and fiber (g), rounded to sensible whole numbers.",
  props: z.object({
    title: z.string(),
    blurb: z.string(),
    servings: z.number(),
    totalTime: z.string(),
    difficulty: z.enum(["easy", "medium", "hard"]),
    emoji: z.string().optional(),
    calories: z.number().optional(),
    carbs: z.number().optional(),
    protein: z.number().optional(),
    fiber: z.number().optional(),
  }),
  component: function RecipeView({ props }) {
    const { servings, setServings } = useCook();
    const { imageUrl, onImageError } = useDishImage(props.title);
    const [showNutrition, setShowNutrition] = useState(false);
    const nutrition = [
      { label: "Calories", value: props.calories, unit: "kcal" },
      { label: "Carbs", value: props.carbs, unit: "g" },
      { label: "Protein", value: props.protein, unit: "g" },
      { label: "Fiber", value: props.fiber, unit: "g" },
    ];

    return (
      <header className="recipe-hero">
        <div className={cx("recipe-photo", !imageUrl && "fallback")}>
          {imageUrl ? (
            <Image
              className="recipe-photo-image"
              src={imageUrl}
              alt={`${props.title} dish`}
              fill
              sizes="100vw"
              unoptimized
              onError={onImageError}
            />
          ) : (
            <span className="recipe-emoji" aria-hidden="true">
              {props.emoji || "🍳"}
            </span>
          )}
          <span className="recipe-photo-label">Tonight&rsquo;s recipe</span>
        </div>
        <div className="recipe-text">
          <h1>{props.title}</h1>
          {props.blurb ? <p className="blurb">{props.blurb}</p> : null}
          <ul className="meta">
            <li>Serves {servings}</li>
            <li>{props.totalTime}</li>
            <li className={cx("level", props.difficulty)}>{props.difficulty}</li>
          </ul>
          <div className="servings-control" aria-label="Adjust servings">
            <span>Servings</span>
            <button type="button" className="btn ghost small" aria-label="Decrease servings" disabled={servings <= 1} onClick={() => setServings(Math.max(1, servings - 1))}>
              −
            </button>
            <strong aria-live="polite">{servings}</strong>
            <button type="button" className="btn ghost small" aria-label="Increase servings" onClick={() => setServings(servings + 1)}>
              +
            </button>
          </div>
          <button
            type="button"
            className="btn ghost nutrition-toggle"
            aria-expanded={showNutrition}
            aria-controls="recipe-nutrition"
            onClick={() => setShowNutrition((shown) => !shown)}
          >
            {showNutrition ? "Hide nutrition" : "Nutrition"}
          </button>
          <section
            className="nutrition-panel"
            id="recipe-nutrition"
            aria-label="Estimated nutrition per serving"
            hidden={!showNutrition}
          >
            <p>Approximate amounts per serving</p>
            <dl>
              {nutrition.map(({ label, value, unit }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{typeof value === "number" ? `${Math.round(value)} ${unit}` : "Not available"}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </header>
    );
  },
});

/* -------------------------------------------------------------------------- */
/*  Ingredient + Pantry                                                       */
/* -------------------------------------------------------------------------- */

export const Ingredient = defineComponent({
  name: "Ingredient",
  description:
    "One ingredient the person ticks off if they have it. name is short and lowercase ('garlic'). amount is human text ('4 cloves', '200 g', 'to taste'). Set optional true for garnishes and nice-to-haves. swap is a short substitution hint for when they lack it ('or 3 tbsp olive oil'). amountValue and unit optionally provide a numeric amount for the servings scaler, while amount remains the readable fallback.",
  props: z.object({
    name: z.string(),
    amount: z.string(),
    optional: z.boolean().optional(),
    swap: z.string().optional(),
    amountValue: z.number().optional(),
    unit: z.string().optional(),
  }),
  component: function IngredientView({ props }) {
    const { have, toggleHave, assumeBasics, servings, baseServings } = useCook();
    const key = norm(props.name);
    const assumed = assumeBasics && isPantryStaple(props.name);
    const has = have.has(key) || assumed;
    const amount = formatAmount(props.amount, props.amountValue, props.unit, servings, baseServings);
    return (
      <li className={cx("ing", has && "has")}>
        <label>
          <input type="checkbox" checked={has} disabled={assumed} onChange={() => toggleHave(props.name)} />
          <span className="box" aria-hidden="true" />
          <span className="ing-name">
            {props.name}
            {props.optional ? <em>optional</em> : null}
          </span>
          <span className="ing-amount">{amount}</span>
        </label>
        {!has && (have.size > 0 || assumeBasics) && props.swap ? <p className="swap">Swap: {props.swap}</p> : null}
      </li>
    );
  },
});

function toIngredients(nodes: unknown): IngredientInfo[] {
  return asArray(nodes)
    .map(propsOf)
    .filter((p) => str(p.name))
    .map((p) => ({
      name: str(p.name),
      amount: str(p.amount),
      amountValue: num(p.amountValue),
      unit: str(p.unit) || undefined,
      optional: p.optional === true,
      swap: str(p.swap) || undefined,
    }));
}

export const Pantry = defineComponent({
  name: "Pantry",
  description:
    "The ingredient checklist. The person ticks what they already have and sees what they can make, what is missing, and swaps. Holds every ingredient of the recipe, in the order they are used.",
  props: z.object({ ingredients: z.array(Ingredient.ref) }),
  component: function PantryView({ props, renderNode }) {
    const { have, setHave, assumeBasics, setAssumeBasics } = useCook();
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const list = toIngredients(props.ingredients);
    const required = list.filter((i) => !i.optional);
    const isAvailable = (name: string) => have.has(norm(name)) || (assumeBasics && isPantryStaple(name));
    const haveCount = list.filter((i) => isAvailable(i.name)).length;
    const missingRequired = required.filter((i) => !isAvailable(i.name));
    const missingAll = list.filter((i) => !isAvailable(i.name));
    const started = have.size > 0 || assumeBasics;
    const pct = list.length ? Math.round((haveCount / list.length) * 100) : 0;
    const groups = groupIngredientNodes(asArray(props.ingredients));

    const rework = () =>
      trigger("Rework the recipe with what I have", undefined, {
        type: "adapt_recipe",
        params: {
          have: list.filter((i) => isAvailable(i.name)).map((i) => i.name),
          missing: missingAll.map((i) => i.name),
        },
      });

    return (
      <section className="pantry" aria-labelledby="pantry-title">
        <div className="pantry-head">
          <h2 id="pantry-title">What do you already have?</h2>
          <p>Tick what&rsquo;s in your kitchen. I&rsquo;ll show what you can make and what to swap.</p>
        </div>

        <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={list.length} aria-valuenow={haveCount} aria-label="Ingredients you have">
          <div className="meter-bar">
            <span style={{ width: `${pct}%` }} />
          </div>
          <p>
            <strong>{haveCount}</strong> of {list.length} ingredients
          </p>
        </div>

        <div className="pantry-actions">
          <button className="btn ghost small" onClick={() => setHave(list.map((i) => i.name))}>
            I have everything
          </button>
          <button className="btn ghost small" onClick={() => setHave([])} disabled={!started}>
            Clear
          </button>
        </div>

        <label className="pantry-staples">
          <input type="checkbox" checked={assumeBasics} onChange={(event) => setAssumeBasics(event.target.checked)} />
          <span>Assume I have salt, oil and water</span>
        </label>

        <div className="ingredient-groups">
          {groups.map((group) => (
            <section className="ingredient-group" key={group.name}>
              <h3>{group.name}</h3>
              <ul className="ingredients">{renderNode(group.items)}</ul>
            </section>
          ))}
        </div>

        {started && !streaming ? (
          missingRequired.length === 0 ? (
            <div className="verdict ok" role="status">
              <strong>You&rsquo;re set.</strong> Everything essential is on the counter.
            </div>
          ) : (
            <div className="verdict warn" role="status">
              <strong>
                Missing {missingRequired.length} essential{missingRequired.length > 1 ? "s" : ""}
              </strong>
              <ul>
                {missingRequired.map((i) => (
                  <li key={i.name}>
                    <b>{i.name}</b>
                    {i.swap ? ` — ${i.swap}` : " — no easy swap"}
                  </li>
                ))}
              </ul>
              <button className="btn primary small" onClick={rework}>
                Rework the recipe with what I have
              </button>
            </div>
          )
        ) : null}
      </section>
    );
  },
});

/* -------------------------------------------------------------------------- */
/*  Step                                                                      */
/* -------------------------------------------------------------------------- */

function TimerPanel({ index, seconds }: { index: number; seconds: number }) {
  const { timers, startTimer, pauseTimer, resetTimer, addTime, dismissTimerAlarm } = useCook();
  const t = timers[index];
  const total = t?.total ?? seconds;
  const remaining = t ? t.remaining : seconds;
  const running = !!t?.running;
  const done = !!t?.done;
  const started = !!t && !done && remaining < total;
  const R = 54;
  const C = 2 * Math.PI * R;
  const frac = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;

  return (
    <section className={cx("timer", running && "running", done && "done")} aria-label="Timer">
      <div className="ring">
        <svg viewBox="0 0 128 128" aria-hidden="true">
          <circle cx="64" cy="64" r={R} className="ring-track" />
          <circle
            cx="64"
            cy="64"
            r={R}
            className="ring-fill"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - (done ? 0 : frac))}
            transform="rotate(-90 64 64)"
          />
        </svg>
        <div className="ring-text">
          <span className="clock" role="timer" aria-live="off">
            {done ? "Done!" : fmtClock(remaining)}
          </span>
          <span className="sub">{done ? "Time's up" : running ? "running" : started ? "paused" : fmtDuration(seconds)}</span>
        </div>
      </div>
      <div className="timer-controls">
        {done ? (
          <button type="button" className="btn primary big" onClick={() => resetTimer(index, seconds)}>
            Reset timer
          </button>
        ) : running ? (
          <button type="button" className="btn primary big" onClick={() => pauseTimer(index)}>
            Pause
          </button>
        ) : (
          <button type="button" className="btn primary big" onClick={() => startTimer(index, seconds)}>
            {started ? "Resume" : "Start timer"}
          </button>
        )}
        <div className="timer-row">
          <button type="button" className="btn ghost small" onClick={() => addTime(index, 60, seconds)}>
            +1 min
          </button>
          <button type="button" className="btn ghost small" onClick={() => resetTimer(index, seconds)} disabled={!t || (!started && !running && !done)}>
            Reset
          </button>
          {done && !t?.alarmDismissed ? (
            <button type="button" className="btn ghost small" onClick={() => dismissTimerAlarm(index)}>
              Dismiss alarm
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export const Step = defineComponent({
  name: "Step",
  description:
    "One cooking step, shown full-screen while the person is on it. title is 2-5 words. instruction is one or two imperative sentences with a sensory cue for doneness. timerSeconds is set only when the step involves waiting or cooking for a duration. technique is set only for a knife cut, with target naming what is being cut. uses lists ingredient names exactly as written in Ingredient. tip is one optional helpful sentence. checkpoint optionally says how to know this step is ready by sight, smell, or sound. warning optionally flags a relevant safety risk. meanwhile optionally suggests useful prep to do while this step cooks or waits.",
  props: z.object({
    title: z.string(),
    instruction: z.string(),
    timerSeconds: z.number().optional(),
    technique: z.enum(["slice", "dice", "mince", "chop", "julienne"]).optional(),
    target: z.string().optional(),
    uses: z.array(z.string()).optional(),
    tip: z.string().optional(),
    checkpoint: z.string().optional(),
    warning: z.string().optional(),
    meanwhile: z.string().optional(),
  }),
  component: function StepView({ props }) {
    const { stepIndex, nextStepTitle, ingredients, have, assumeBasics, servings, baseServings } = useCook();
    const [speechSupported, setSpeechSupported] = useState(false);
    const speak = useCallback(() => {
      if (!speechSupported) return;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(`${props.title}. ${props.instruction}`));
    }, [props.title, props.instruction, speechSupported]);

    useEffect(() => {
      setSpeechSupported(
        "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined",
      );
    }, []);

    useEffect(() => {
      if (!speechSupported) return;
      return () => window.speechSynthesis.cancel();
    }, [speechSupported, stepIndex]);

    const seconds = props.timerSeconds && props.timerSeconds > 0 ? Math.round(props.timerSeconds) : 0;
    const needed = (props.uses ?? []).map((name) => {
      const hit = ingredients.find((i) => norm(i.name) === norm(name)) ?? ingredients.find((i) => norm(i.name).includes(norm(name)));
      const ingredientName = hit?.name ?? name;
      const available = have.has(norm(ingredientName)) || (assumeBasics && isPantryStaple(ingredientName));
      return {
        name,
        amount: hit ? formatAmount(hit.amount, hit.amountValue, hit.unit, servings, baseServings) : undefined,
        missing: (have.size > 0 || assumeBasics) && !available,
      };
    });
    return (
      <article className={cx("step", seconds > 0 && "has-timer")}>
        <div className="step-heading">
          <h2 className="step-title">{props.title}</h2>
          {speechSupported ? (
            <button className="btn ghost small read-aloud" type="button" onClick={speak}>
              Read aloud
            </button>
          ) : null}
        </div>
        <p className="step-body">{props.instruction}</p>

        <div className={cx("step-visuals", seconds > 0 && props.technique && "multiple-visuals")}>
          {props.technique ? <TechniqueGuide key={stepIndex} kind={props.technique as Technique} target={props.target} /> : null}
          {seconds > 0 ? <TimerPanel index={stepIndex} seconds={seconds} /> : null}
        </div>

        {props.checkpoint || props.warning || props.meanwhile ? (
          <div className="step-callouts">
            {props.checkpoint ? (
              <aside className="step-callout checkpoint">
                <strong>Ready when</strong>
                <p>{props.checkpoint}</p>
              </aside>
            ) : null}
            {props.warning ? (
              <aside className="step-callout warning">
                <strong>Safety</strong>
                <p>{props.warning}</p>
              </aside>
            ) : null}
            {props.meanwhile ? (
              <aside className="step-callout meanwhile">
                <strong>Meanwhile</strong>
                <p>{props.meanwhile}</p>
              </aside>
            ) : null}
          </div>
        ) : null}

        {needed.length > 0 ? (
          <ul className="chips" aria-label="You'll need">
            {needed.map((n) => (
              <li key={n.name} className={cx("chip", n.missing && "missing")}>
                <b>{n.name}</b>
                {n.amount ? <span>{n.amount}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}

        {props.tip ? (
          <aside className="tip">
            <strong>Tip</strong> {props.tip}
          </aside>
        ) : null}
        {nextStepTitle ? <p className="up-next">Up next: {nextStepTitle}</p> : null}
      </article>
    );
  },
});

export const Dish = defineComponent({
  name: "Dish",
  description:
    "One possible dish for the person's available ingredients. name is the dish to search for, emoji is one food emoji, pitch is a short description, and missing lists a few extra ingredients they may need. A food photo is looked up automatically from the dish name; include a button that starts a recipe search.",
  props: z.object({
    name: z.string(),
    emoji: z.string(),
    pitch: z.string(),
    missing: z.array(z.string()),
  }),
  component: function DishView({ props }) {
    const trigger = useTriggerAction();
    const { imageUrl, onImageError } = useDishImage(props.name);
    return (
      <article className="dish-card">
        <div className={cx("dish-card-photo", !imageUrl && "fallback")}>
          {imageUrl ? (
            <Image
              className="dish-card-photo-image"
              src={imageUrl}
              alt={`${props.name} dish`}
              fill
              sizes="(max-width: 720px) 100vw, 33vw"
              unoptimized
              onError={onImageError}
            />
          ) : (
            <span className="dish-emoji" aria-hidden="true">{props.emoji}</span>
          )}
        </div>
        <div className="dish-card-heading">
          <h2>{props.name}</h2>
        </div>
        <p>{props.pitch}</p>
        {props.missing.length > 0 ? (
          <p className="dish-missing">You may also need: {props.missing.join(", ")}</p>
        ) : (
          <p className="dish-missing">You have everything you need.</p>
        )}
        <button
          className="btn primary"
          onClick={() => void trigger(`Find a recipe for ${props.name}`, undefined, { type: "find_recipe", params: { query: props.name } })}
        >
          Cook this
        </button>
      </article>
    );
  },
});

export const DishIdeas = defineComponent({
  name: "DishIdeas",
  description:
    "The root screen for suggesting dishes from ingredients the person has. Show exactly three Dish cards, with realistic names, short pitches, and only the extra ingredients they may be missing.",
  props: z.object({ dishes: z.array(Dish.ref) }),
  component: function DishIdeasView({ props, renderNode }) {
    return (
      <div className="flow">
        <main className="screen">
          <p className="eyebrow">From your fridge</p>
          <h1 className="screen-title">Here are a few ideas</h1>
          <div className="dish-ideas">{renderNode(props.dishes)}</div>
        </main>
      </div>
    );
  },
});

/* -------------------------------------------------------------------------- */
/*  CookFlow (the root)                                                       */
/* -------------------------------------------------------------------------- */

const STAGES: { id: Stage; label: string }[] = [
  { id: "recipe", label: "Recipe" },
  { id: "pantry", label: "Ingredients" },
  { id: "outline", label: "Plan" },
  { id: "cook", label: "Cook" },
];

export const CookFlow = defineComponent({
  name: "CookFlow",
  description:
    "The whole cooking session and the root of every answer. It shows the recipe overview, a separate ingredient check, the step plan, then one cooking step at a time with its main visual, timer, and controls. Steps are in cooking order.",
  props: z.object({
    recipe: Recipe.ref,
    pantry: Pantry.ref,
    steps: z.array(Step.ref),
  }),
  component: function CookFlowView({ props, renderNode }) {
    const streaming = useIsStreaming();
    const trigger = useTriggerAction();
    const seed = useContext(SeedContext);
    const { initialSession, canSave, saveSession, clearSession } = useContext(SessionContext);
    const recipe = propsOf(props.recipe);
    const baseServings = Math.max(1, Math.round(num(recipe.servings) ?? 1));
    const [stage, setStage] = useState<Stage>(() => initialSession?.stage ?? "recipe");
    const { imageUrl: doneImage, loading: doneImageLoading, onImageError: onDoneImageError } = useDishImage(
      str(recipe.title),
      stage === "done",
    );
    const [stepIndex, setStepIndex] = useState(() => initialSession?.stepIndex ?? 0);
    const [servings, setServings] = useState(baseServings);
    const [assumeBasics, setAssumeBasics] = useState(false);
    const [have, setHaveState] = useState<Set<string>>(() => new Set((initialSession?.have ?? seed.have).map(norm)));
    const { timers, start, pause, reset, addTime, dismissAlarm } = useTimers(initialSession?.timers);
    const touchStart = useRef<{ x: number; y: number } | null>(null);

    const ingredients = useMemo(() => toIngredients(propsOf(props.pantry).ingredients), [props.pantry]);
    const steps = asArray(props.steps).map((n) => {
      const p = propsOf(n);
      return { title: str(p.title), seconds: num(p.timerSeconds) ?? 0, technique: str(p.technique) };
    });
    const stepCount = steps.length;
    const index = Math.min(stepIndex, Math.max(0, stepCount - 1));

    const go = useCallback((s: Stage, i = 0) => {
      setStage(s);
      setStepIndex(i);
    }, []);

    const finish = useCallback(() => {
      clearSession();
      setStage("done");
    }, [clearSession]);

    const previousStep = useCallback(() => {
      if (index > 0) setStepIndex(index - 1);
      else go("outline");
    }, [go, index]);
    const nextStep = useCallback(() => {
      if (index < stepCount - 1) setStepIndex(index + 1);
      else finish();
    }, [finish, index, stepCount]);

    const onTouchStart = useCallback((event: TouchEvent<HTMLElement>) => {
      const target = event.target;
      if (target instanceof Element && target.closest("button, input, textarea, select")) {
        touchStart.current = null;
        return;
      }
      const touch = event.touches[0];
      touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
    }, []);
    const onTouchEnd = useCallback(
      (event: TouchEvent<HTMLElement>) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start || stage !== "cook") return;
        const touch = event.changedTouches[0];
        if (!touch) return;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
        if (dx < 0) nextStep();
        else previousStep();
      },
      [nextStep, previousStep, stage],
    );

    useEffect(() => {
      if (stage === "done") {
        clearSession();
        return;
      }
      if (!canSave) return;
      saveSession({
        recipeTitle: str(recipe.title, "Your recipe"),
        stage,
        stepIndex: index,
        have: [...have],
        timers,
      });
    }, [stage, index, have, timers, recipe.title, canSave, saveSession, clearSession]);

    useEffect(() => {
      window.scrollTo({ top: 0 });
    }, [stage, index]);

    useEffect(() => {
      if (stage !== "cook") return;
      let lock: WakeLockSentinel | null = null;
      let cancelled = false;
      navigator.wakeLock
        ?.request("screen")
        .then((l) => {
          if (cancelled) void l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {});
      return () => {
        cancelled = true;
        void lock?.release().catch(() => {});
      };
    }, [stage]);

    useEffect(() => {
      if (stage !== "cook") return;
      const onKey = (e: KeyboardEvent) => {
        const el = e.target as HTMLElement | null;
        if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
        if (e.key === "ArrowRight") nextStep();
        else if (e.key === "ArrowLeft") previousStep();
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [stage, nextStep, previousStep]);

    const ctx = useMemo(
      () => ({
        stage,
        have: have as ReadonlySet<string>,
        toggleHave: (name: string) =>
          setHaveState((prev) => {
            const next = new Set(prev);
            const k = norm(name);
            if (next.has(k)) next.delete(k);
            else next.add(k);
            return next;
          }),
        setHave: (names: string[]) => setHaveState(new Set(names.map(norm))),
        ingredients,
        stepIndex: index,
        stepCount,
        nextStepTitle: index + 1 < stepCount ? steps[index + 1].title || `Step ${index + 2}` : null,
        baseServings,
        servings,
        setServings,
        assumeBasics,
        setAssumeBasics,
        timers,
        startTimer: start,
        pauseTimer: pause,
        resetTimer: reset,
        addTime,
        dismissTimerAlarm: dismissAlarm,
      }),
      [
        stage,
        have,
        ingredients,
        index,
        stepCount,
        steps,
        baseServings,
        servings,
        assumeBasics,
        timers,
        start,
        pause,
        reset,
        addTime,
        dismissAlarm,
      ],
    );

    const background = Object.entries(timers)
      .map(([i, t]) => ({ i: Number(i), t }))
      .filter(({ i, t }) => (t.running || t.done) && steps[i]);

    const leave = () => {
      if (stage === "cook" && !window.confirm("Leave this recipe? Your place and timers will be lost.")) return;
      void trigger("Start over", undefined, { type: "restart" });
    };

    const totalTimed = steps.reduce((sum, s) => sum + s.seconds, 0);
    return (
      <CookContext.Provider value={ctx}>
        <div className={cx("flow", stage === "cook" && "cooking")}>
          <nav className="topbar" aria-label="Progress">
            <button className="brand" onClick={leave} aria-label="Start a new recipe">
              <span aria-hidden="true">🍳</span> Cook with me
            </button>
            <div className="topbar-actions">
              <ol className="stages" hidden={stage === "cook"}>
                {STAGES.map((s, i) => {
                  const order = ["recipe", "pantry", "outline", "cook", "done"];
                  const cur = order.indexOf(stage);
                  return (
                    <li key={s.id} className={cx(stage === s.id && "on", cur > i && "past")}>
                      {s.label}
                    </li>
                  );
                })}
              </ol>
            </div>
          </nav>

          {stage === "cook" ? (
            <button
              className="step-count-float"
              type="button"
              aria-label={`Step ${index + 1} of ${stepCount}. Open the plan.`}
              onClick={() => go("outline")}
            >
              Step {index + 1} / {stepCount}
            </button>
          ) : null}

          {background.length > 0 ? (
            <ul className="bg-timers" aria-label="Timers running">
              {background.map(({ i, t }) => (
                <li key={i}>
                  <button className={cx(t.done && "done", t.running && "running")} onClick={() => go("cook", i)}>
                    <span aria-hidden="true">⏱</span> {steps[i].title || `Step ${i + 1}`} · <b>{t.done ? "Done!" : fmtClock(t.remaining)}</b>
                  </button>
                  {t.done && !t.alarmDismissed ? (
                    <button className="dismiss-alarm" aria-label={`Dismiss alarm for ${steps[i].title || `step ${i + 1}`}`} onClick={() => dismissAlarm(i)}>
                      Dismiss
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          <main
            className={cx("screen", stage === "cook" && "swipeable")}
            onTouchStart={stage === "cook" ? onTouchStart : undefined}
            onTouchEnd={stage === "cook" ? onTouchEnd : undefined}
          >
            {stage === "recipe" ? (
              <>
                {renderNode(props.recipe)}
                {streaming ? <p className="writing">Still writing the recipe&hellip;</p> : null}
              </>
            ) : null}

            {stage === "pantry" ? (
              <>
                <p className="eyebrow">{str(recipe.title, "Your recipe")}</p>
                {renderNode(props.pantry)}
                {streaming ? <p className="writing">Still writing the recipe&hellip;</p> : null}
              </>
            ) : null}

            {stage === "outline" ? (
              <section className="outline-wrap">
                <p className="eyebrow">{str(recipe.title, "Your recipe")}</p>
                <h2 className="screen-title">The plan</h2>
                <p className="lede">
                  {stepCount} steps{totalTimed > 0 ? `, ${fmtDuration(totalTimed)} on the timers` : ""}. Tap a step to jump in, or start from the top.
                </p>
                <ol className="outline">
                  {steps.map((s, i) => (
                    <li key={i}>
                      <button onClick={() => go("cook", i)}>
                        <span className="n">{i + 1}</span>
                        <span className="t">{s.title || `Step ${i + 1}`}</span>
                        {s.technique ? <span className="badge knife">{s.technique}</span> : null}
                        {s.seconds > 0 ? <span className="badge time">{fmtDuration(s.seconds)}</span> : null}
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            {stage === "cook" ? renderNode(asArray(props.steps)[index]) : null}

            {stage === "done" ? (
              <section className="done">
                <div className="done-photo">
                  {doneImage ? (
                    <Image
                      className="done-photo-image"
                      src={doneImage}
                      alt={`${str(recipe.title, "Your meal")} ready to serve`}
                      fill
                      sizes="(max-width: 720px) 100vw, 680px"
                      unoptimized
                      onError={onDoneImageError}
                    />
                  ) : (
                    <p role="status">{doneImageLoading ? "Finding a photo of your meal…" : "Meal photo unavailable"}</p>
                  )}
                </div>
                <h2 className="screen-title">Dinner is served.</h2>
                <p className="lede">You made {str(recipe.title, "it")}. Enjoy it while it&rsquo;s hot.</p>
                <div className="done-actions">
                  <button className="btn primary big" onClick={() => void trigger("Cook something else", undefined, { type: "restart" })}>
                    Cook something else
                  </button>
                  <button className="btn ghost" onClick={() => go("outline")}>
                    Back to the steps
                  </button>
                </div>
              </section>
            ) : null}
          </main>

          {stage !== "done" ? (
            <footer className="footer">
              {stage === "recipe" ? (
                <button className="btn primary big grow" disabled={streaming || stepCount === 0} onClick={() => go("pantry")}>
                  Check ingredients
                </button>
              ) : null}
              {stage === "pantry" ? (
                <>
                  <button className="btn ghost big" onClick={() => go("recipe")}>
                    Recipe
                  </button>
                  <button className="btn primary big grow" disabled={streaming || stepCount === 0} onClick={() => go("outline")}>
                    See the plan
                  </button>
                </>
              ) : null}
              {stage === "outline" ? (
                <>
                  <button className="btn ghost big" onClick={() => go("pantry")}>
                    Ingredients
                  </button>
                  <button className="btn primary big grow" disabled={streaming || stepCount === 0} onClick={() => go("cook", 0)}>
                    Start cooking
                  </button>
                </>
              ) : null}
              {stage === "cook" ? (
                <>
                  <button className="btn ghost big" onClick={previousStep}>
                    {index > 0 ? "Back" : "Plan"}
                  </button>
                  <button className="btn primary big grow" onClick={nextStep}>
                    {index < stepCount - 1 ? "Next step" : "Finish"}
                  </button>
                </>
              ) : null}
            </footer>
          ) : null}
        </div>
      </CookContext.Provider>
    );
  },
});

/* -------------------------------------------------------------------------- */
/*  Host-only screens: the landing form, the loader and the notice            */
/*  (kept out of the model-facing library, drawn from programs the app writes) */
/* -------------------------------------------------------------------------- */

const IDEAS = ["Jollof rice", "Shakshuka", "Garlic butter pasta", "Banana pancakes", "Chicken curry"];

export const Intake = defineComponent({
  name: "Intake",
  description: "The landing screen: search for a recipe or paste one in.",
  props: z.object({}),
  component: function IntakeView() {
    const trigger = useTriggerAction();
    const { savedSession } = useContext(SessionContext);
    const [mode, setMode] = useState<"search" | "paste" | "fridge">("search");
    const [query, setQuery] = useState("");
    const [text, setText] = useState("");
    const [have, setHave] = useState("");

    const search = (q: string) => {
      const value = q.trim();
      if (value) void trigger(`Find a recipe for ${value}`, undefined, { type: "find_recipe", params: { query: value } });
    };
    const paste = () => {
      const value = text.trim();
      if (value.length >= 20) void trigger("Use my recipe", undefined, { type: "parse_recipe", params: { text: value } });
    };
    const suggest = () => {
      const ingredients = have.split(",").map((item) => item.trim()).filter(Boolean);
      if (ingredients.length) {
        void trigger("Suggest dishes from what I have", undefined, {
          type: "suggest_dishes",
          params: { have: ingredients },
        });
      }
    };

    return (
      <div className="flow intake">
        <main className="screen">
          <p className="brand-mark">
            <span aria-hidden="true">🍳</span> Cook with me
          </p>
          <h1 className="hero-title">What are we cooking?</h1>
          <p className="lede">Search for a dish or paste your own recipe. I&rsquo;ll check your pantry, lay out the steps, and stay with you at the stove.</p>

          {savedSession ? (
            <button
              className="continue-card"
              type="button"
              onClick={() => void trigger(`Continue ${savedSession.recipeTitle}`, undefined, { type: "resume" })}
            >
              Continue {savedSession.recipeTitle}, step {savedSession.stepIndex + 1}
            </button>
          ) : null}

          <div className="seg wide" role="tablist" aria-label="How to start">
            <button role="tab" aria-selected={mode === "search"} className={mode === "search" ? "on" : ""} onClick={() => setMode("search")}>
              Search a recipe
            </button>
            <button role="tab" aria-selected={mode === "paste"} className={mode === "paste" ? "on" : ""} onClick={() => setMode("paste")}>
              Paste a recipe
            </button>
            <button role="tab" aria-selected={mode === "fridge"} className={mode === "fridge" ? "on" : ""} onClick={() => setMode("fridge")}>
              From my fridge
            </button>
          </div>

          {mode === "search" ? (
            <form
              className="intake-form"
              onSubmit={(e) => {
                e.preventDefault();
                search(query);
              }}
            >
              <label className="sr-only" htmlFor="q">
                Recipe to search for
              </label>
              <input id="q" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. egusi soup, shakshuka, banana pancakes" autoComplete="off" />
              <button className="btn primary big" type="submit" disabled={!query.trim()}>
                Find recipe
              </button>
              <ul className="ideas" aria-label="Ideas">
                {IDEAS.map((idea) => (
                  <li key={idea}>
                    <button type="button" className="chip-btn" onClick={() => search(idea)}>
                      {idea}
                    </button>
                  </li>
                ))}
              </ul>
            </form>
          ) : mode === "paste" ? (
            <form
              className="intake-form"
              onSubmit={(e) => {
                e.preventDefault();
                paste();
              }}
            >
              <label className="sr-only" htmlFor="r">
                Recipe text
              </label>
              <textarea id="r" value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder={"Paste ingredients and method here.\n\n2 cups rice\n1 onion, diced\n…"} />
              <button className="btn primary big" type="submit" disabled={text.trim().length < 20}>
                Use this recipe
              </button>
            </form>
          ) : (
            <form
              className="intake-form"
              onSubmit={(e) => {
                e.preventDefault();
                suggest();
              }}
            >
              <label className="sr-only" htmlFor="have">
                Ingredients you have
              </label>
              <input
                id="have"
                value={have}
                onChange={(e) => setHave(e.target.value)}
                placeholder="e.g. eggs, tomato, onion"
                autoComplete="off"
              />
              <button className="btn primary big" type="submit" disabled={!have.split(",").some((item) => item.trim())}>
                Suggest dishes
              </button>
            </form>
          )}

          <button className="link" onClick={() => void trigger("Try a sample", undefined, { type: "demo" })}>
            Just show me how it works (sample recipe)
          </button>
        </main>
      </div>
    );
  },
});

export const Loading = defineComponent({
  name: "Loading",
  description: "A waiting screen with a simmering pot.",
  props: z.object({ message: z.string(), hint: z.string().optional() }),
  component: ({ props }) => (
    <div className="flow loading">
      <main className="screen center">
        <div className="pot" aria-hidden="true">
          <i className="steam s1" />
          <i className="steam s2" />
          <i className="steam s3" />
          <div className="lid" />
          <div className="body" />
        </div>
        <h2 className="screen-title" role="status">
          {props.message}
        </h2>
        {props.hint ? <p className="lede">{props.hint}</p> : null}
      </main>
    </div>
  ),
});

export const Notice = defineComponent({
  name: "Notice",
  description: "A friendly error or empty-state screen with a way back.",
  props: z.object({ title: z.string(), message: z.string(), actionLabel: z.string().optional() }),
  component: function NoticeView({ props }) {
    const trigger = useTriggerAction();
    return (
      <div className="flow">
        <main className="screen center">
          <div className="done-emoji" aria-hidden="true">
            🥣
          </div>
          <h2 className="screen-title">{props.title}</h2>
          <p className="lede">{props.message}</p>
          <button className="btn primary big" onClick={() => void trigger("Back to start", undefined, { type: "restart" })}>
            {props.actionLabel || "Back to start"}
          </button>
        </main>
      </div>
    );
  },
});
