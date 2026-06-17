import { describe, expect, test } from "vitest";
import {
  createHorizontalBorder,
  formatApprovalDiffPreview,
  formatContextLine,
  formatInputContextLine,
  formatMessageLabel,
  formatStatusLine,
  parseMessageContent,
  messageBlockSpacing,
  uiPalette
} from "../src/tui/layout.js";

describe("tui layout helpers", () => {
  test("creates a horizontal border without vertical sides", () => {
    expect(createHorizontalBorder(8)).toBe("────────");
    expect(createHorizontalBorder(2)).toBe("──");
  });

  test("formats compact runtime status", () => {
    const status = formatStatusLine({
      modelName: "deepseek-v4-pro",
      reasoningEffort: "high",
      messageCount: 4,
      sessionId: "12345678-aaaa-bbbb-cccc-123456789000",
      busy: false
    });

    expect(status).toContain("deepseek-v4-pro");
    expect(status).toContain("reasoning: high");
    expect(status).toContain("messages: 4");
    expect(status).toContain("session: 12345678");
    expect(status).not.toContain("cwd:");
    expect(status).not.toContain("security:");
  });

  test("formats context line for top-level workspace visibility", () => {
    expect(
      formatContextLine({
        cwd: "/Users/fty/Documents/code/agent-runtime",
        securityMode: "original"
      })
    ).toBe("cwd: agent-runtime | security: original");
  });

  test("uses Agent as the assistant label instead of copied reference names", () => {
    expect(formatMessageLabel("assistant")).toBe("Agent");
    expect(formatMessageLabel("user")).toBe("You");
  });

  test("formats input context line below the input box", () => {
    const context = formatInputContextLine({
      modelName: "deepseek-chat",
      reasoningEffort: "high",
      cwd: "/Users/fty/Documents/code/agent-runtime",
      securityMode: "strict"
    });

    expect(context).toBe("deepseek-chat | reasoning: high | security: strict | cwd: agent-runtime");
  });

  test("defines relaxed message block spacing", () => {
    expect(messageBlockSpacing).toBe(1);
  });

  test("keeps the UI palette restrained and project-neutral", () => {
    expect(uiPalette.accent).toBe("#f2a65a");
    expect(uiPalette.assistant).toBe("#7ee787");
    expect(uiPalette.heading).toBe("#79c0ff");
    expect(uiPalette.inlineCode).toBe("#ffd166");
  });

  test("formats approval diff preview with semantic colors", () => {
    const rows = formatApprovalDiffPreview([
      { kind: "remove", text: "old text" },
      { kind: "add", text: "new text" },
      { kind: "context", text: "note.md" }
    ]);

    expect(rows).toEqual([
      { color: uiPalette.remove, text: "- old text" },
      { color: uiPalette.add, text: "+ new text" },
      { color: uiPalette.muted, text: "  note.md" }
    ]);
  });

  test("parses headings, lists, quotes, code blocks, and inline code", () => {
    const lines = parseMessageContent(
      [
        "## 结果",
        "",
        "- 读取 `src/index.tsx`",
        "> 注意权限",
        "```ts",
        "const ok = true;",
        "```",
        "完成"
      ].join("\n")
    );

    expect(lines).toEqual([
      { kind: "heading", depth: 2, spans: [{ kind: "text", text: "结果" }] },
      { kind: "blank", spans: [] },
      {
        kind: "list",
        spans: [
          { kind: "text", text: "读取 " },
          { kind: "inlineCode", text: "src/index.tsx" }
        ]
      },
      { kind: "quote", spans: [{ kind: "text", text: "注意权限" }] },
      { kind: "code", language: "ts", spans: [{ kind: "code", text: "const ok = true;" }] },
      { kind: "text", spans: [{ kind: "text", text: "完成" }] }
    ]);
  });

  test("parses bold spans while keeping inline code literal", () => {
    const lines = parseMessageContent("这是 **重点**，而 `code **不是粗体**` 保持原样");

    expect(lines).toEqual([
      {
        kind: "text",
        spans: [
          { kind: "text", text: "这是 " },
          { kind: "bold", text: "重点" },
          { kind: "text", text: "，而 " },
          { kind: "inlineCode", text: "code **不是粗体**" },
          { kind: "text", text: " 保持原样" }
        ]
      }
    ]);
  });
});
