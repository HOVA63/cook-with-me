import librarySpec from "@/generated/spec.json";
import { createOpenAI } from "@ai-sdk/openai";
import { generateSystemPrompt } from "@openuidev/lang-core";
import { streamText } from "ai";

import { MODEL } from "@/lib/model";

// The generated spec carries the library and its prompt options; generateSystemPrompt takes them separately.
const { promptOptions, ...library } = librarySpec;

export const runtime = "nodejs";
export const maxDuration = 60;

/** The stream is plain OpenUI Lang. A failure mid-stream is appended after this marker. */
const ERROR_MARK = "\n\u0000ERROR:";

interface CookRequest {
  mode?: "search" | "paste" | "adapt" | "suggest";
  query?: string;
  text?: string;
  have?: string[];
  missing?: string[];
  previous?: string;
}

export async function POST(req: Request) {
  const apiKey = process.env.THESYS_API_KEY;
  if (!apiKey) {
    return json(
      "THESYS_API_KEY is not set. Run `npx @openuidev/cli@latest generate-api-key` in the project folder, then restart the dev server.",
      500,
    );
  }

  let body: CookRequest;
  try {
    body = (await req.json()) as CookRequest;
  } catch {
    return json("The request body was not valid JSON.", 400);
  }

  const prompt = await buildPrompt(body, apiKey, req.signal);
  if (typeof prompt !== "string") return prompt;

  const openai = createOpenAI({ baseURL: "https://api.thesys.dev/v1", apiKey });
  let streamError: unknown = null;

  const result = streamText({
    model: openai.chat(MODEL),
    system: generateSystemPrompt({ cloud: true, library, promptOptions }),
    messages: [{ role: "user", content: prompt }],
    reasoning: "low",
    abortSignal: req.signal,
    onError: ({ error }) => {
      streamError = error;
    },
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of result.textStream) controller.enqueue(encoder.encode(chunk));
      } catch (error) {
        streamError = streamError ?? error;
      }
      if (streamError && !req.signal.aborted) {
        controller.enqueue(encoder.encode(ERROR_MARK + describe(streamError)));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function buildPrompt(body: CookRequest, apiKey: string, signal: AbortSignal): Promise<string | Response> {
  switch (body.mode) {
    case "search": {
      const query = (body.query ?? "").trim().slice(0, 200);
      if (!query) return json("Tell me what you want to cook.", 400);
      const reference = await searchRecipes(query, apiKey, signal);
      return [
        `Build a complete cooking session for: "${query}".`,
        reference
          ? `Use the reference material below to settle on one well-regarded version. Rewrite it in your own words; do not copy text.\n\n<reference>\n${reference}\n</reference>`
          : "Use your own knowledge of a classic, well-regarded version.",
      ].join("\n\n");
    }
    case "paste": {
      const text = (body.text ?? "").trim().slice(0, 12000);
      if (text.length < 20) return json("That recipe looks too short to use.", 400);
      return `Turn this recipe into a cooking session.\n\n<recipe>\n${text}\n</recipe>`;
    }
    case "adapt": {
      const have = list(body.have);
      const missing = list(body.missing);
      const previous = (body.previous ?? "").slice(0, 12000);
      if (!previous) return json("There is no recipe to rework.", 400);
      return [
        "Rework this cooking session so the person can cook it with what they have right now.",
        `They have: ${have.join(", ") || "(nothing ticked)"}.`,
        `They do not have: ${missing.join(", ") || "(nothing)"}.`,
        "Use substitutes from what they have, drop what they lack when the dish still works, and keep the dish close to the original.",
        `Current session:\n<recipe>\n${previous}\n</recipe>`,
      ].join("\n\n");
    }
    case "suggest": {
      const have = list(body.have);
      if (have.length === 0) return json("List a few ingredients you have.", 400);
      return [
        "Suggest exactly three distinct, practical dishes the person can make with the ingredients they have.",
        `Available ingredients: ${have.join(", ")}.`,
        "Return a DishIdeas root with exactly three Dish cards. Each card needs a dish name, one food emoji, a short appetizing pitch, and a missing list of only a few useful extra ingredients. Prefer dishes where most ingredients are already available.",
      ].join("\n\n");
    }
    default:
      return json("Unknown request.", 400);
  }
}

const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 80)).slice(0, 60) : [];

/** Web search through the OpenUI Search API (free monthly quota). A failure just means no reference. */
async function searchRecipes(query: string, apiKey: string, signal: AbortSignal): Promise<string> {
  try {
    const res = await fetch("https://api.thesys.dev/v1/search/web", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: `${query} recipe ingredients method`, num_results: 4 }),
      signal,
    });
    if (!res.ok) return "";
    const data = (await res.json()) as { results?: { title?: string; url?: string; text?: string }[] };
    return (data.results ?? [])
      .filter((r) => r.text)
      .map((r) => `${r.title ?? "Untitled"} (${r.url ?? ""})\n${(r.text ?? "").slice(0, 2500)}`)
      .join("\n\n---\n\n");
  } catch {
    return "";
  }
}

/** Show the Gateway's own message when it gave one: it says which limit was hit and where to fix it. */
function describe(error: unknown): string {
  const e = error as { message?: string; responseBody?: string } | undefined;
  if (e?.responseBody) {
    try {
      const parsed = JSON.parse(e.responseBody) as { error?: { message?: string } };
      if (parsed.error?.message) return parsed.error.message;
    } catch {
      /* fall through */
    }
  }
  return e?.message || "The recipe could not be generated.";
}

function json(message: string, status: number): Response {
  return Response.json({ error: { message } }, { status });
}
