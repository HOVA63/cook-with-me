"use client";

import { defineComponent, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { useContext, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { CookContext, SeedContext, useCook, type IngredientInfo, type Stage } from "./context";
import { asArray, fmtClock, fmtDuration, norm, num, propsOf, str } from "./helpers";
import { TechniqueGuide, type Technique } from "./technique";
import { useTimers } from "./use-timers";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/* -------------------------------------------------------------------------- */
/*  Recipe                                                                    */
/* -------------------------------------------------------------------------- */

export const Recipe = defineComponent({
  name: "Recipe",
  description:
    "The recipe's title card: name, one-line pitch, servings, total time as text like '35 min', difficulty, and one emoji for the dish.",
  props: z.object({
    title: z.string(),
    blurb: z.string(),
    servings: z.number(),
    totalTime: z.string(),
    difficulty: z.enum(["easy", "medium", "hard"]),
    emoji: z.string().optional(),
  }),
  component: ({ props }) => (
    <header className="recipe-hero">
      <div className="recipe-emoji" aria-hidden="true">
        {props.emoji || "🍳"}
      </div>
      <div className="recipe-text">
        <h1>{props.title}</h1>
        {props.blurb ? <p className="blurb">{props.blurb}</p> : null}
        <ul className="meta">
          <li>Serves {props.servings}</li>
          <li>{props.totalTime}</li>
          <li className={cx("level", props.difficulty)}>{props.difficulty}</li>
        </ul>
      </div>
    </header>
  ),
});

/* -------------------------------------------------------------------------- */
/*  Ingredient + Pantry                                                       */
/* -------------------------------------------------------------------------- */

export const Ingredient = defineComponent({
  name: "Ingredient",
  description:
    "One ingredient the person ticks off if they have it. name is short and lowercase ('garlic'). amount is human text ('4 cloves', '200 g', 'to taste'). Set optional true for garnishes and nice-to-haves. swap is a short substitution hint for when they lack it ('or 3 tbsp olive oil').",
  props: z.object({
    name: z.string(),
    amount: z.string(),
    optional: z.boolean().optional(),
    swap: z.string().optional(),
  }),
  component: function IngredientView({ props }) {
    const { have, toggleHave } = useCook();
    const key = norm(props.name);
    const has = have.has(key);
    return (
      <li className={cx("ing", has && "has")}>
        <label>
          <input type="checkbox" checked={has} onChange={() => toggleHave(props.name)} />
          <span className="box" aria-hidden="true" />
          <span className="ing-name">
            {props.name}
            {props.optional ? <em>optional</em> : null}
          </span>
          <span className="ing-amount">{props.amount}</span>
        </label>
        {!has && have.size > 0 && props.swap ? <p className="swap">Swap: {props.swap}</p> : null}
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
    const { have, setHave } = useCook();
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const list = toIngredients(props.ingredients);
    const required = list.filter((i) => !i.optional);
    const haveCount = list.filter((i) => have.has(norm(i.name))).length;
    const missingRequired = required.filter((i) => !have.has(norm(i.name)));
    const missingAll = list.filter((i) => !have.has(norm(i.name)));
    const started = have.size > 0;
    const pct = list.length ? Math.round((haveCount / list.length) * 100) : 0;

    const rework = () =>
      trigger("Rework the recipe with what I have", undefined, {
        type: "adapt_recipe",
        params: {
          have: list.filter((i) => have.has(norm(i.name))).map((i) => i.name),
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

        <ul className="ingredients">{renderNode(props.ingredients)}</ul>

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
  const { timers, startTimer, pauseTimer, resetTimer, addTime } = useCook();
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
          <button className="btn primary big" onClick={() => resetTimer(index, seconds)}>
            Reset timer
          </button>
        ) : running ? (
          <button className="btn primary big" onClick={() => pauseTimer(index)}>
            Pause
          </button>
        ) : (
          <button className="btn primary big" onClick={() => startTimer(index, seconds)}>
            {started ? "Resume" : "Start timer"}
          </button>
        )}
        <div className="timer-row">
          <button className="btn ghost small" onClick={() => addTime(index, 60, seconds)}>
            +1 min
          </button>
          <button className="btn ghost small" onClick={() => resetTimer(index, seconds)} disabled={!t || (!started && !running && !done)}>
            Reset
          </button>
        </div>
      </div>
    </section>
  );
}

export const Step = defineComponent({
  name: "Step",
  description:
    "One cooking step, shown full-screen while the person is on it. title is 2-5 words. instruction is one or two imperative sentences with a sensory cue for doneness. timerSeconds is set only when the step involves waiting or cooking for a duration. technique is set only for a knife cut, with target naming what is being cut. uses lists ingredient names exactly as written in Ingredient. tip is one optional helpful sentence.",
  props: z.object({
    title: z.string(),
    instruction: z.string(),
    timerSeconds: z.number().optional(),
    technique: z.enum(["slice", "dice", "mince", "chop", "julienne"]).optional(),
    target: z.string().optional(),
    uses: z.array(z.string()).optional(),
    tip: z.string().optional(),
  }),
  component: function StepView({ props }) {
    const { stepIndex, stepCount, ingredients, have } = useCook();
    const seconds = props.timerSeconds && props.timerSeconds > 0 ? Math.round(props.timerSeconds) : 0;
    const needed = (props.uses ?? []).map((name) => {
      const hit = ingredients.find((i) => norm(i.name) === norm(name)) ?? ingredients.find((i) => norm(i.name).includes(norm(name)));
      return { name, amount: hit?.amount, missing: have.size > 0 && !have.has(norm(hit?.name ?? name)) };
    });
    return (
      <article className="step">
        <p className="eyebrow">
          Step {stepIndex + 1} of {stepCount}
        </p>
        <h2 className="step-title">{props.title}</h2>
        <p className="step-body">{props.instruction}</p>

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

        {seconds > 0 ? <TimerPanel index={stepIndex} seconds={seconds} /> : null}
        {props.technique ? <TechniqueGuide key={stepIndex} kind={props.technique as Technique} target={props.target} /> : null}
        {props.tip ? (
          <aside className="tip">
            <strong>Tip</strong> {props.tip}
          </aside>
        ) : null}
      </article>
    );
  },
});

/* -------------------------------------------------------------------------- */
/*  CookFlow (the root)                                                       */
/* -------------------------------------------------------------------------- */

const STAGES: { id: Stage; label: string }[] = [
  { id: "pantry", label: "Ingredients" },
  { id: "outline", label: "Plan" },
  { id: "cook", label: "Cook" },
];

export const CookFlow = defineComponent({
  name: "CookFlow",
  description:
    "The whole cooking session and the root of every answer. It shows the ingredient check, then the step plan, then one full-screen step at a time with timers. Steps are in cooking order.",
  props: z.object({
    recipe: Recipe.ref,
    pantry: Pantry.ref,
    steps: z.array(Step.ref),
  }),
  component: function CookFlowView({ props, renderNode }) {
    const streaming = useIsStreaming();
    const trigger = useTriggerAction();
    const seed = useContext(SeedContext);
    const [stage, setStage] = useState<Stage>("pantry");
    const [stepIndex, setStepIndex] = useState(0);
    const [have, setHaveState] = useState<Set<string>>(() => new Set(seed.have.map(norm)));
    const { timers, start, pause, reset, addTime } = useTimers();

    const recipe = propsOf(props.recipe);
    const ingredients = useMemo(() => toIngredients(propsOf(props.pantry).ingredients), [props.pantry]);
    const steps = asArray(props.steps).map((n) => {
      const p = propsOf(n);
      return { title: str(p.title), seconds: num(p.timerSeconds) ?? 0, technique: str(p.technique) };
    });
    const stepCount = steps.length;
    const index = Math.min(stepIndex, Math.max(0, stepCount - 1));

    const go = (s: Stage, i = 0) => {
      setStage(s);
      setStepIndex(i);
    };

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
        if (e.key === "ArrowRight") {
          if (index < stepCount - 1) setStepIndex(index + 1);
          else setStage("done");
        } else if (e.key === "ArrowLeft" && index > 0) setStepIndex(index - 1);
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [stage, index, stepCount]);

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
        timers,
        startTimer: start,
        pauseTimer: pause,
        resetTimer: reset,
        addTime,
      }),
      [stage, have, ingredients, index, stepCount, timers, start, pause, reset, addTime],
    );

    const background = Object.entries(timers)
      .map(([i, t]) => ({ i: Number(i), t }))
      .filter(({ i, t }) => (t.running || t.done) && !(stage === "cook" && i === index) && steps[i]);

    const leave = () => {
      if (stage === "cook" && !window.confirm("Leave this recipe? Your place and timers will be lost.")) return;
      void trigger("Start over", undefined, { type: "restart" });
    };

    const totalTimed = steps.reduce((sum, s) => sum + s.seconds, 0);

    return (
      <CookContext.Provider value={ctx}>
        <div className="flow">
          <nav className="topbar" aria-label="Progress">
            <button className="brand" onClick={leave} aria-label="Start a new recipe">
              <span aria-hidden="true">🍳</span> Cook with me
            </button>
            <ol className="stages">
              {STAGES.map((s, i) => {
                const order = ["pantry", "outline", "cook", "done"];
                const cur = order.indexOf(stage);
                return (
                  <li key={s.id} className={cx(stage === s.id && "on", cur > i && "past")}>
                    {s.label}
                  </li>
                );
              })}
            </ol>
          </nav>

          {background.length > 0 ? (
            <ul className="bg-timers" aria-label="Timers running">
              {background.map(({ i, t }) => (
                <li key={i}>
                  <button className={cx(t.done && "done")} onClick={() => go("cook", i)}>
                    <span aria-hidden="true">⏱</span> {steps[i].title || `Step ${i + 1}`} · <b>{t.done ? "Done!" : fmtClock(t.remaining)}</b>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <main className="screen">
            {stage === "pantry" ? (
              <>
                {renderNode(props.recipe)}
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
                <div className="done-emoji" aria-hidden="true">
                  {str(recipe.emoji, "🍽️")}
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
              {stage === "pantry" ? (
                <button className="btn primary big grow" disabled={streaming || stepCount === 0} onClick={() => go("outline")}>
                  See the plan
                </button>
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
                  <button className="btn ghost big" onClick={() => (index > 0 ? setStepIndex(index - 1) : go("outline"))}>
                    {index > 0 ? "Back" : "Plan"}
                  </button>
                  <button
                    className="btn primary big grow"
                    onClick={() => (index < stepCount - 1 ? setStepIndex(index + 1) : setStage("done"))}
                  >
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
    const [mode, setMode] = useState<"search" | "paste">("search");
    const [query, setQuery] = useState("");
    const [text, setText] = useState("");

    const search = (q: string) => {
      const value = q.trim();
      if (value) void trigger(`Find a recipe for ${value}`, undefined, { type: "find_recipe", params: { query: value } });
    };
    const paste = () => {
      const value = text.trim();
      if (value.length >= 20) void trigger("Use my recipe", undefined, { type: "parse_recipe", params: { text: value } });
    };

    return (
      <div className="flow intake">
        <main className="screen">
          <p className="brand-mark">
            <span aria-hidden="true">🍳</span> Cook with me
          </p>
          <h1 className="hero-title">What are we cooking?</h1>
          <p className="lede">Search for a dish or paste your own recipe. I&rsquo;ll check your pantry, lay out the steps, and stay with you at the stove.</p>

          <div className="seg wide" role="tablist" aria-label="How to start">
            <button role="tab" aria-selected={mode === "search"} className={mode === "search" ? "on" : ""} onClick={() => setMode("search")}>
              Search a recipe
            </button>
            <button role="tab" aria-selected={mode === "paste"} className={mode === "paste" ? "on" : ""} onClick={() => setMode("paste")}>
              Paste a recipe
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
          ) : (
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
