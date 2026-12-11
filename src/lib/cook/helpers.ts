/** Small helpers shared by the Cook With Me components. No React in here. */

/** Props of a child node the renderer hands to a parent (an evaluated ElementNode). */
export function propsOf(node: unknown): Record<string, unknown> {
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: unknown }).props;
    if (props && typeof props === "object") return props as Record<string, unknown>;
  }
  return {};
}

export function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value == null ? [] : [value];
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Ingredient names are matched case-insensitively, ignoring extra spaces. */
export function norm(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/** 125 -> "2:05" */
export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** 540 -> "9 min", 45 -> "45 sec", 3900 -> "1 h 5 min" */
export function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} sec`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}
