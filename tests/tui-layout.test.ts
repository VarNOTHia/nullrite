import { describe, expect, test } from "vitest";
import {
  createHorizontalBorder,
  formatApprovalDiffPreview,
  formatContextLine,
  formatInputContextLine,
  formatMessageLabel,
  formatStatusLine,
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
    expect(uiPalette.accent).toBe("#d99a52");
    expect(uiPalette.assistant).toBe("#8fbf7f");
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
});
