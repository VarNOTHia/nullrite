import { describe, expect, test } from "vitest";
import {
  createHorizontalBorder,
  formatMessageLabel,
  formatStatusLine,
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
  });

  test("uses Agent as the assistant label instead of copied reference names", () => {
    expect(formatMessageLabel("assistant")).toBe("Agent");
    expect(formatMessageLabel("user")).toBe("●");
  });

  test("keeps the UI palette restrained and project-neutral", () => {
    expect(uiPalette.accent).toBe("#d99a52");
    expect(uiPalette.assistant).toBe("#8fbf7f");
  });
});
