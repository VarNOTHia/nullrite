import type { ChatRole } from "../runtime/types.js";

interface StatusLineInput {
  modelName?: string;
  reasoningEffort?: string;
  messageCount: number;
  sessionId?: string;
  busy: boolean;
}

export const uiPalette = {
  title: "#d7dce8",
  text: "#c3cad7",
  muted: "#788391",
  accent: "#d99a52",
  assistant: "#8fbf7f",
  border: "#5f6b7a",
  input: "#eef1d3",
  error: "#ff6b6b"
} as const;

export function createHorizontalBorder(width: number): string {
  return "─".repeat(Math.max(2, width));
}

export function formatMessageLabel(role: ChatRole): string {
  return role === "assistant" ? "Agent" : "●";
}

export function formatStatusLine(input: StatusLineInput): string {
  const parts = [
    input.modelName ?? "model: -",
    input.reasoningEffort ? `reasoning: ${input.reasoningEffort}` : undefined,
    `messages: ${input.messageCount}`,
    input.sessionId ? `session: ${input.sessionId.slice(0, 8)}` : "session: -",
    input.busy ? "streaming" : undefined
  ].filter(Boolean);

  return parts.join(" | ");
}
