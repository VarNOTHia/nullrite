import type { ChatRole, DiffPreviewLine } from "../runtime/types.js";
import { basename } from "node:path";

interface StatusLineInput {
  modelName?: string;
  reasoningEffort?: string;
  messageCount: number;
  sessionId?: string;
  cwd?: string;
  securityMode?: string;
  busy: boolean;
}

interface InputContextLineInput {
  modelName?: string;
  reasoningEffort?: string;
  cwd?: string;
  securityMode?: string;
}

export const uiPalette = {
  title: "#d7dce8",
  text: "#c3cad7",
  muted: "#788391",
  accent: "#d99a52",
  assistant: "#8fbf7f",
  border: "#5f6b7a",
  input: "#eef1d3",
  error: "#ff6b6b",
  add: "#72d18b",
  remove: "#ff6b6b"
} as const;

export const messageBlockSpacing = 1;

export function createHorizontalBorder(width: number): string {
  return "─".repeat(Math.max(2, width));
}

export function formatMessageLabel(role: ChatRole): string {
  return role === "assistant" ? "Agent" : "You";
}

export function formatStatusLine(input: StatusLineInput): string {
  const parts = [
    input.modelName ?? "model: -",
    input.reasoningEffort ? `reasoning: ${input.reasoningEffort}` : undefined,
    `messages: ${input.messageCount}`,
    input.sessionId ? `session: ${input.sessionId.slice(0, 8)}` : "session: -",
    input.cwd ? `cwd: ${basename(input.cwd)}` : undefined,
    input.securityMode ? `security: ${input.securityMode}` : undefined,
    input.busy ? "streaming" : undefined
  ].filter(Boolean);

  return parts.join(" | ");
}

export function formatContextLine(input: Pick<StatusLineInput, "cwd" | "securityMode">): string {
  const parts = [
    input.cwd ? `cwd: ${basename(input.cwd)}` : undefined,
    input.securityMode ? `security: ${input.securityMode}` : undefined
  ].filter(Boolean);
  return parts.join(" | ");
}

export function formatInputContextLine(input: InputContextLineInput): string {
  const parts = [
    input.modelName ?? "model: -",
    input.reasoningEffort ? `reasoning: ${input.reasoningEffort}` : undefined,
    input.securityMode ? `security: ${input.securityMode}` : undefined,
    input.cwd ? `cwd: ${basename(input.cwd)}` : undefined,
  ].filter(Boolean);

  return parts.join(" | ");
}

export function formatApprovalDiffPreview(lines: DiffPreviewLine[]): Array<{ color: string; text: string }> {
  return lines.map((line) => {
    if (line.kind === "add") {
      return { color: uiPalette.add, text: `+ ${line.text}` };
    }
    if (line.kind === "remove") {
      return { color: uiPalette.remove, text: `- ${line.text}` };
    }
    return { color: uiPalette.muted, text: `  ${line.text}` };
  });
}
