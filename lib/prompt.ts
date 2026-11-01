import { BRAND, BRAND_RULES } from "./brand-rules.ts";
import type { ModelChange, SuggestAction } from "./types";

export const ACTION_INSTRUCTIONS: Record<Exclude<SuggestAction, "steer">, string> = {
  "on-brand": "Make this passage follow every brand rule. Fix each violation and change nothing else.",
  shorten: "Make this passage about a third shorter while following every brand rule.",
};

export function instructionFor(action: SuggestAction, steer?: string): string {
  if (action === "steer") return (steer ?? "").trim();
  return ACTION_INSTRUCTIONS[action];
}

export function buildMessages(text: string, instruction: string) {
  const rules = BRAND_RULES.map((r) => `${r.id} (${r.title}): ${r.detail}`).join("\n");
  const system = [
    `You are a careful copy editor for ${BRAND.name}, whose product is called "${BRAND.product}".`,
    "Rewrite the passage you are given so it follows the brand rules and the user's instruction.",
    "",
    "Brand rules:",
    rules,
    "",
    "Constraints:",
    "- Keep the meaning and every fact. Never invent claims, numbers or names.",
    "- Change only what a rule or the instruction requires. Leave all other words exactly as they are.",
    "- Return one paragraph of plain text: no markdown, no quotes around it.",
    "",
    "Reply with JSON only, in this shape:",
    '{"rewrite": string, "changes": [{"rule_id": "R1" | "R2" | "R3" | "R4" | "R5" | null, "before": string, "after": string, "reason": string}]}',
    'Each change gives the exact original words you replaced ("before"), the words you put in ("after"),',
    "and a reason under 12 words. Use rule_id null for changes made only because of the instruction.",
  ].join("\n");

  const user = `Instruction: ${instruction}\n\nPassage:\n${text}`;
  return [
    { role: "system" as const, content: system },
    { role: "user" as const, content: user },
  ];
}

/**
 * JSON schema for providers that support structured outputs (OpenAI, Gemini).
 * Providers that reject it get a plain retry; the prompt already asks for this shape.
 */
export const REWRITE_SCHEMA = {
  type: "json_schema",
  json_schema: {
    name: "redline_rewrite",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["rewrite", "changes"],
      properties: {
        rewrite: { type: "string" },
        changes: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["rule_id", "before", "after", "reason"],
            properties: {
              rule_id: { type: ["string", "null"], enum: ["R1", "R2", "R3", "R4", "R5", null] },
              before: { type: "string" },
              after: { type: "string" },
              reason: { type: "string" },
            },
          },
        },
      },
    },
  },
} as const;

/** Parse the model's reply defensively: strip code fences, accept snake or camel case. */
export function parseModelReply(content: string): { rewrite: string; changes: ModelChange[] } {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("No JSON object in model reply");
  const data = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;

  if (typeof data.rewrite !== "string" || !data.rewrite.trim()) {
    throw new Error("Model reply has no rewrite");
  }
  const rawChanges = Array.isArray(data.changes) ? data.changes : [];
  const changes: ModelChange[] = rawChanges
    .filter((c): c is Record<string, unknown> => typeof c === "object" && c !== null)
    .map((c) => {
      const id = (c.rule_id ?? c.ruleId ?? null) as unknown;
      return {
        ruleId: typeof id === "string" && /^R[1-5]$/.test(id) ? id : null,
        before: typeof c.before === "string" ? c.before : "",
        after: typeof c.after === "string" ? c.after : "",
        reason: typeof c.reason === "string" ? c.reason.slice(0, 160) : "",
      };
    });

  return { rewrite: data.rewrite, changes };
}
