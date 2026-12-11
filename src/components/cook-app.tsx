"use client";

import { createParser, Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SeedContext } from "@/lib/cook/context";
import { appLibrary } from "@/lib/cook/library";
import { DEMO_PROGRAM, INTAKE_PROGRAM, loadingProgram, noticeProgram } from "@/lib/cook/programs";

/** Matches the marker the API appends after a mid-stream failure. */
const ERROR_MARK = "\u0000ERROR:";

type CookRequest =
  | { mode: "search"; query: string }
  | { mode: "paste"; text: string }
  | { mode: "adapt"; have: string[]; missing: string[]; previous: string };

interface HostEvent {
  type: string;
  params?: Record<string, unknown>;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export default function CookApp() {
  // The landing screen, the loader and every error are OpenUI programs too: OpenUI draws every screen.
  const [program, setProgram] = useState(INTAKE_PROGRAM);
  const [streaming, setStreaming] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [seed, setSeed] = useState<string[]>([]);
  const current = useRef("");
  const abort = useRef<AbortController | null>(null);

  const parser = useMemo(() => createParser(appLibrary.toJSONSchema(), "CookFlow"), []);
  const isUsable = useCallback(
    (text: string) => {
      const result = parser.parse(text);
      return result.root !== null && result.root.typeName === "CookFlow" && result.meta.errors.length === 0;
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
          show(DEMO_PROGRAM);
          break;
        case "restart":
          abort.current?.abort();
          current.current = "";
          setStreaming(false);
          setSeed([]);
          show(INTAKE_PROGRAM);
          break;
        default:
          break;
      }
    },
    [run, show],
  );

  return (
    <SeedContext.Provider value={{ have: seed }}>
      <Renderer
        key={generation}
        response={program}
        library={appLibrary}
        isStreaming={streaming}
        onAction={(event) => onAction(event as unknown as HostEvent)}
      />
    </SeedContext.Provider>
  );
}
