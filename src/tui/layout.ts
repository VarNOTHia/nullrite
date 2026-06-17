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

export type MessageLineKind = "text" | "heading" | "list" | "quote" | "code" | "blank";

export type MessageSpanKind = "text" | "inlineCode" | "bold" | "code";

export interface MessageSpan {
  kind: MessageSpanKind;
  text: string;
}

export interface MessageLine {
  kind: MessageLineKind;
  spans: MessageSpan[];
  depth?: number;
  language?: string;
}

export const uiPalette = {
  title: "#e6edf3",
  text: "#c9d1d9",
  muted: "#7d8590",
  accent: "#f2a65a",
  assistant: "#7ee787",
  border: "#3f4a56",
  input: "#f0f6c2",
  heading: "#79c0ff",
  inlineCode: "#ffd166",
  code: "#d2e7ff",
  codeBorder: "#5f6b7a",
  quote: "#a5d6ff",
  listMarker: "#f2cc60",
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

export function parseMessageContent(content: string): MessageLine[] {
  const lines = content.split(/\r?\n/);
  const parsed: MessageLine[] = [];
  let codeLanguage: string | undefined;
  let inCodeBlock = false;

  for (const line of lines) {
    const fence = line.match(/^```([\w.+-]*)\s*$/);
    if (fence) {
      inCodeBlock = !inCodeBlock;
      codeLanguage = inCodeBlock ? fence[1] || undefined : undefined;
      continue;
    }

    if (inCodeBlock) {
      parsed.push({
        kind: "code",
        language: codeLanguage,
        spans: [{ kind: "code", text: line }]
      });
      continue;
    }

    if (!line.trim()) {
      parsed.push({ kind: "blank", spans: [] });
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      parsed.push({
        kind: "heading",
        depth: heading[1]!.length,
        spans: parseInlineSpans(heading[2]!)
      });
      continue;
    }

    const list = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);
    if (list) {
      parsed.push({ kind: "list", spans: parseInlineSpans(list[1]!) });
      continue;
    }

    const quote = line.match(/^>\s?(.+)$/);
    if (quote) {
      parsed.push({ kind: "quote", spans: parseInlineSpans(quote[1]!) });
      continue;
    }

    parsed.push({ kind: "text", spans: parseInlineSpans(line) });
  }

  return parsed;
}

function parseInlineSpans(text: string): MessageSpan[] {
  const spans: MessageSpan[] = [];
  let index = 0;

  function pushText(value: string) {
    if (value) {
      spans.push({ kind: "text", text: value });
    }
  }

  while (index < text.length) {
    const codeStart = text.indexOf("`", index);
    const boldStart = text.indexOf("**", index);

    if (codeStart === -1 && boldStart === -1) {
      pushText(text.slice(index));
      break;
    }

    if (codeStart !== -1 && (boldStart === -1 || codeStart < boldStart)) {
      const codeEnd = text.indexOf("`", codeStart + 1);
      if (codeEnd === -1) {
        pushText(text.slice(index));
        break;
      }
      pushText(text.slice(index, codeStart));
      spans.push({ kind: "inlineCode", text: text.slice(codeStart + 1, codeEnd) });
      index = codeEnd + 1;
      continue;
    }

    const boldEnd = text.indexOf("**", boldStart + 2);
    if (boldEnd === -1) {
      pushText(text.slice(index));
      break;
    }
    pushText(text.slice(index, boldStart));
    spans.push({ kind: "bold", text: text.slice(boldStart + 2, boldEnd) });
    index = boldEnd + 2;
  }

  return spans.length > 0 ? spans : [{ kind: "text", text }];
}
