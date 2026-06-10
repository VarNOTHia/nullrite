import { describe, expect, test } from "vitest";
import { applySlashCommand } from "../src/tui/commands.js";
import type { RuntimeConfig, SessionSummary } from "../src/runtime/types.js";
import { defaultAgentLoopBudget } from "../src/runtime/loops/agent-loop.js";

const config: RuntimeConfig = {
  cwd: "/project",
  sessionDir: "/project/.agent-runtime/sessions",
  defaultSecurityMode: "strict",
  loopBudget: defaultAgentLoopBudget,
  defaultModelName: "deepseek-chat",
  defaultModel: {
    name: "deepseek-chat",
    displayName: "DeepSeek Chat",
    apiModel: "deepseek-chat",
    baseUrl: "https://api.deepseek.com/v1",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    apiKey: "key",
    supportsReasoningEffort: false
  },
  models: {
    "deepseek-chat": {
      name: "deepseek-chat",
      displayName: "DeepSeek Chat",
      apiModel: "deepseek-chat",
      baseUrl: "https://api.deepseek.com/v1",
      apiKeyEnv: "DEEPSEEK_API_KEY",
      apiKey: "key",
      supportsReasoningEffort: false
    },
    "deepseek-reasoner": {
      name: "deepseek-reasoner",
      displayName: "DeepSeek Reasoner",
      apiModel: "deepseek-reasoner",
      baseUrl: "https://api.deepseek.com/v1",
      apiKeyEnv: "DEEPSEEK_API_KEY",
      apiKey: "key",
      supportsReasoningEffort: true,
      reasoningEfforts: ["low", "medium", "high"],
      defaultReasoningEffort: "medium"
    }
  }
};

const sessions: SessionSummary[] = [
  {
    id: "session-a",
    title: "你好",
    createdAt: "2026-06-09T00:00:00.000Z",
    updatedAt: "2026-06-09T00:00:00.000Z",
    messageCount: 2,
    modelName: "deepseek-chat",
    securityMode: "strict"
  }
];

describe("applySlashCommand", () => {
  test("switches model and reasoning effort", () => {
    const result = applySlashCommand({
      input: "/model deepseek-reasoner high",
      config,
      sessions
    });

    expect(result).toEqual({
      type: "set-model",
      modelName: "deepseek-reasoner",
      reasoningEffort: "high",
      message: "已切换模型：deepseek-reasoner，reasoning_effort=high"
    });
  });

  test("lists model usage when model command has no args", () => {
    const result = applySlashCommand({
      input: "/model",
      config,
      sessions
    });

    expect(result.type).toBe("info");
    if (result.type !== "info") {
      throw new Error("expected info result");
    }
    expect(result.message).toContain("deepseek-chat");
    expect(result.message).toContain("/model <name> [reasoning_effort]");
  });

  test("restores a session by id", () => {
    const result = applySlashCommand({
      input: "/session session-a",
      config,
      sessions
    });

    expect(result).toEqual({
      type: "restore-session",
      sessionId: "session-a",
      message: "已切换到 session：session-a"
    });
  });

  test("lists sessions when session command has no args", () => {
    const result = applySlashCommand({
      input: "/session",
      config,
      sessions
    });

    expect(result.type).toBe("info");
    if (result.type !== "info") {
      throw new Error("expected info result");
    }
    expect(result.message).toContain("session-a");
    expect(result.message).toContain("/session <id>");
  });

  test("switches session security mode", () => {
    const result = applySlashCommand({
      input: "/security trusted",
      config,
      sessions
    });

    expect(result).toEqual({
      type: "set-security",
      securityMode: "trusted",
      message: "已切换安全等级：trusted"
    });
  });

  test("switches back to original custom security mode", () => {
    const result = applySlashCommand({
      input: "/security original",
      config,
      sessions
    });

    expect(result).toEqual({
      type: "set-security",
      securityMode: "original",
      message: "已切换安全等级：original"
    });
  });

  test("requests editing the session security policy", () => {
    const result = applySlashCommand({
      input: "/security edit",
      config,
      sessions
    });

    expect(result).toEqual({
      type: "edit-security",
      message: "正在打开当前 session 的自定义安全配置。"
    });
  });

  test("lists security modes", () => {
    const result = applySlashCommand({
      input: "/security",
      config,
      sessions
    });

    expect(result.type).toBe("info");
    if (result.type !== "info") {
      throw new Error("expected info result");
    }
    expect(result.message).toContain("strict");
    expect(result.message).toContain("balanced");
    expect(result.message).toContain("trusted");
    expect(result.message).toContain("original");
  });
});
