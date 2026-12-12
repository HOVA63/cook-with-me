"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { playTick, unlockAudio } from "./audio";

export type Technique = "slice" | "dice" | "mince" | "chop" | "julienne";

interface Cut {
  axis: "v" | "h";
  /** Distance in px from the left (v) or top (h) edge of the ingredient. */
  pos: number;
}

const BOX = { x: 36, y: 56, w: 288, h: 96 };
const VIEW = { w: 360, h: 208 };

function lines(axis: "v" | "h", n: number, jitter: number[] = []): Cut[] {
  const span = axis === "v" ? BOX.w : BOX.h;
  return Array.from({ length: n }, (_, i) => ({
    axis,
    pos: Math.round(((i + 1) * span) / (n + 1) + (jitter[i] ?? 0)),
  }));
}

function buildCuts(kind: Technique): Cut[] {
  switch (kind) {
    case "slice":
      return lines("v", 11);
    case "julienne":
      return lines("h", 6);
    case "dice":
      return [...lines("v", 7), ...lines("h", 2)];
    case "chop":
      return [...lines("v", 5, [-9, 7, -4, 10, -6]), ...lines("h", 1, [6])];
    case "mince":
      return [...lines("v", 14), ...lines("h", 7)];
  }
}

const INFO: Record<Technique, { name: string; unit: string; tips: string[] }> = {
  slice: {
    name: "Slice",
    unit: "slice",
    tips: [
      "Curl your fingertips under and let your knuckles guide the blade (the claw grip).",
      "Rock the knife forward and down. Don't press straight down.",
      "Aim for slices about the thickness of a coin.",
    ],
  },
  dice: {
    name: "Dice",
    unit: "cut",
    tips: [
      "Cut planks first, then strips, then turn and cut across for even cubes.",
      "Keep the tip of the knife on the board and lift only the heel.",
      "Same size, same cooking time. Aim for pieces about 1 cm wide.",
    ],
  },
  mince: {
    name: "Mince",
    unit: "cut",
    tips: [
      "Chop it roughly first, then rock the knife over the pile, fingers flat on the spine.",
      "Keep gathering the pieces back into the middle and go again.",
      "Stop when the pieces are about the size of a grain of rice.",
    ],
  },
  chop: {
    name: "Chop",
    unit: "cut",
    tips: [
      "Rough is fine. Aim for pieces of roughly the same size, not perfect ones.",
      "Steady the food with your claw grip and keep your thumb tucked behind your fingers.",
      "Slow and accurate beats fast and messy.",
    ],
  },
  julienne: {
    name: "Julienne",
    unit: "strip",
    tips: [
      "Trim one side flat so the food can't roll, then cut thin planks.",
      "Stack a few planks and cut them lengthwise into matchsticks.",
      "Aim for strips about 3 mm wide and the same length.",
    ],
  },
};

function colorFor(target: string | undefined): string {
  const t = (target ?? "").toLowerCase();
  const table: [RegExp, string][] = [
    [/onion|shallot|leek|spring/, "#E7D3E6"],
    [/garlic/, "#F4E9CC"],
    [/carrot/, "#F08A24"],
    [/tomato/, "#E0412F"],
    [/pepper|capsicum|chil/, "#D8362B"],
    [/parsley|coriander|cilantro|basil|mint|dill|herb|sage|thyme|scallion/, "#6FA14A"],
    [/ginger/, "#E6C58A"],
    [/potato|yam|plantain/, "#E9D9A8"],
    [/cucumber|courgette|zucchini|celery/, "#8DB660"],
    [/mushroom/, "#CDB79E"],
    [/lemon|lime|citrus/, "#F2DC6B"],
    [/chicken|beef|pork|meat/, "#E9B7A5"],
  ];
  return table.find(([re]) => re.test(t))?.[1] ?? "#CFE0A5";
}

function Knife({ cut }: { cut: Cut }) {
  const blade = (cut.axis === "v" ? BOX.h : BOX.w) + 34;
  const cx = cut.axis === "v" ? BOX.x + cut.pos : BOX.x + BOX.w / 2;
  const cy = cut.axis === "v" ? BOX.y + BOX.h / 2 : BOX.y + cut.pos;
  return (
    <g transform={`translate(${cx} ${cy}) rotate(${cut.axis === "h" ? 90 : 0})`}>
      <g className="knife-press">
        <rect x={-2.5} y={-blade / 2} width={5} height={blade} rx={2.5} fill="#C9D1D8" stroke="#8D98A2" strokeWidth={1} />
        <rect x={-6} y={-blade / 2 - 36} width={12} height={38} rx={5} fill="#3B2A20" />
        <circle cx={0} cy={-blade / 2 - 22} r={1.6} fill="#D9B77A" />
        <circle cx={0} cy={-blade / 2 - 10} r={1.6} fill="#D9B77A" />
      </g>
    </g>
  );
}

function Scene({ kind, target, cuts, plan }: { kind: Technique; target?: string; cuts: number; plan: Cut[] }) {
  const fill = colorFor(target);
  const done = plan.slice(0, cuts);
  const current = cuts > 0 ? plan[cuts - 1] : plan[0];
  return (
    <svg
      className="board"
      viewBox={`0 0 ${VIEW.w} ${VIEW.h}`}
      role="img"
      aria-label={`${INFO[kind].name}${target ? ` the ${target}` : ""}: cut ${cuts} of ${plan.length}`}
    >
      <rect x={6} y={14} width={VIEW.w - 12} height={VIEW.h - 28} rx={22} fill="#D9B58A" />
      <rect x={6} y={14} width={VIEW.w - 12} height={VIEW.h - 28} rx={22} fill="none" stroke="#B88F63" strokeWidth={2} />
      <rect x={BOX.x} y={BOX.y} width={BOX.w} height={BOX.h} rx={14} fill={fill} stroke="rgba(0,0,0,.18)" strokeWidth={1.5} />
      {done.map((c, i) =>
        c.axis === "v" ? (
          <line
            key={i}
            className="cut-line"
            x1={BOX.x + c.pos}
            x2={BOX.x + c.pos}
            y1={BOX.y - 1}
            y2={BOX.y + BOX.h + 1}
            stroke="#D9B58A"
            strokeWidth={3}
          />
        ) : (
          <line
            key={i}
            className="cut-line"
            x1={BOX.x - 1}
            x2={BOX.x + BOX.w + 1}
            y1={BOX.y + c.pos}
            y2={BOX.y + c.pos}
            stroke="#D9B58A"
            strokeWidth={3}
          />
        ),
      )}
      {current ? <Knife key={cuts} cut={current} /> : null}
    </svg>
  );
}

/**
 * An animated cutting board. "Watch" plays the cuts in a loop. "Practice" waits for you to tap
 * (or press space) once per cut, so you can rehearse the rhythm before the real thing.
 */
export function TechniqueGuide({ kind, target }: { kind: Technique; target?: string }) {
  const plan = useMemo(() => buildCuts(kind), [kind]);
  const info = INFO[kind];
  const [mode, setMode] = useState<"watch" | "practice">("watch");
  const [cuts, setCuts] = useState(0);
  const [tipsOpen, setTipsOpen] = useState(false);

  useEffect(() => {
    if (mode !== "watch") return;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const id = window.setInterval(() => {
      setCuts((c) => (c >= plan.length + 3 ? 0 : c + 1));
    }, reduce ? 1100 : 650);
    return () => window.clearInterval(id);
  }, [mode, plan.length]);

  const switchMode = (next: "watch" | "practice") => {
    setMode(next);
    setCuts(0);
  };

  const finished = mode === "practice" && cuts >= plan.length;
  const shown = Math.min(cuts, plan.length);

  const cut = useCallback(() => {
    unlockAudio();
    setCuts((c) => {
      if (c >= plan.length) return c;
      playTick();
      return c + 1;
    });
  }, [plan.length]);

  useEffect(() => {
    if (mode !== "practice") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return;
      e.preventDefault();
      cut();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, cut]);

  return (
    <section className="technique" aria-label={`${info.name} technique`}>
      <div className="technique-head">
        <h3>
          {info.name}
          {target ? <span> · {target}</span> : null}
        </h3>
        <div className="seg" role="tablist" aria-label="Technique mode">
          <button role="tab" aria-selected={mode === "watch"} className={mode === "watch" ? "on" : ""} onClick={() => switchMode("watch")}>
            Watch
          </button>
          <button
            role="tab"
            aria-selected={mode === "practice"}
            className={mode === "practice" ? "on" : ""}
            onClick={() => switchMode("practice")}
          >
            Practice
          </button>
        </div>
      </div>

      <Scene kind={kind} target={target} cuts={shown} plan={plan} />

      {mode === "practice" ? (
        <div className="practice">
          <p className="count" aria-live="polite">
            {finished ? "All cut. Nicely done." : `${shown} of ${plan.length} cuts`}
          </p>
          {finished ? (
            <button className="btn ghost" onClick={() => setCuts(0)}>
              Go again
            </button>
          ) : (
            <button className="btn primary big" onClick={cut}>
              Cut <kbd>space</kbd>
            </button>
          )}
        </div>
      ) : (
        <p className="count" aria-live="off">
          {shown === 0 ? "Watch the rhythm, then try it in Practice." : `Cut ${Math.min(shown, plan.length)} of ${plan.length}`}
        </p>
      )}

      <button
        className="tips-toggle btn ghost small"
        aria-expanded={tipsOpen}
        onClick={() => setTipsOpen((open) => !open)}
      >
        {tipsOpen ? "Hide tips" : "Tips"}
      </button>
      <ul className={tipsOpen ? "tips open" : "tips"}>
        {info.tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}
