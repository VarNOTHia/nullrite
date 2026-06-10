import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { loadRuntimeConfig } from "../src/runtime/config.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("loadRuntimeConfig", () => {
  test("loads models.toml and falls back to project-local session dir", async () => {
    const cwd = join(process.cwd(), ".tmp", crypto.randomUUID());
    await mkdir(cwd, { recursive: true });
    await writeFile(
      join(cwd, "models.toml"),
      [
        'default_model = "fast"',
        "",
        "[models.fast]",
        'name = "fast"',
        'display_name = "Fast Model"',
        'api_model = "deepseek-chat"',
        'base_url = "https://api.deepseek.com/v1"',
        'api_key_env = "DEEPSEEK_API_KEY"',
        "supports_reasoning_effort = false",
        "",
        "[models.reasoner]",
        'name = "reasoner"',
        'display_name = "Reasoner"',
        'api_model = "deepseek-reasoner"',
        'base_url = "https://api.deepseek.com/v1"',
        'api_key_env = "DEEPSEEK_API_KEY"',
        "supports_reasoning_effort = true",
        'reasoning_efforts = ["low", "medium", "high"]',
        'default_reasoning_effort = "medium"',
        ""
      ].join("\n")
    );

    const config = await loadRuntimeConfig({ cwd, env: { DEEPSEEK_API_KEY: "test-key" } });

    expect(config.defaultModel.name).toBe("fast");
    expect(config.models.reasoner?.supportsReasoningEffort).toBe(true);
    expect(config.models.reasoner?.defaultReasoningEffort).toBe("medium");
    expect(config.sessionDir).toBe(join(cwd, ".agent-runtime", "sessions"));
    expect(config.loopBudget).toMatchObject({
      maxRounds: 40,
      maxToolCalls: 160,
      maxDurationMs: 600000,
      modelIdleTimeoutMs: 120000,
      maxConsecutiveRepeatedToolCalls: 3,
      maxConsecutiveToolErrors: 3,
      maxNoProgressRounds: 6
    });
  });

  test("uses SESSION_DIR from env when provided", async () => {
    const cwd = join(process.cwd(), ".tmp", crypto.randomUUID());
    await mkdir(cwd, { recursive: true });
    await writeFile(
      join(cwd, "models.toml"),
      [
        'default_model = "fast"',
        "",
        "[models.fast]",
        'name = "fast"',
        'display_name = "Fast Model"',
        'api_model = "deepseek-chat"',
        'base_url = "https://api.deepseek.com/v1"',
        'api_key_env = "DEEPSEEK_API_KEY"',
        "supports_reasoning_effort = false",
        ""
      ].join("\n")
    );

    const config = await loadRuntimeConfig({
      cwd,
      env: {
        DEEPSEEK_API_KEY: "test-key",
        SESSION_DIR: "custom-sessions"
      }
    });

    expect(config.sessionDir).toBe(join(cwd, "custom-sessions"));
  });

  test("loads agent loop budget overrides from env", async () => {
    const cwd = join(process.cwd(), ".tmp", crypto.randomUUID());
    await mkdir(cwd, { recursive: true });
    await writeFile(
      join(cwd, "models.toml"),
      [
        'default_model = "fast"',
        "",
        "[models.fast]",
        'name = "fast"',
        'display_name = "Fast Model"',
        'api_model = "deepseek-chat"',
        'base_url = "https://api.deepseek.com/v1"',
        'api_key_env = "DEEPSEEK_API_KEY"',
        "supports_reasoning_effort = false",
        ""
      ].join("\n")
    );

    const config = await loadRuntimeConfig({
      cwd,
      env: {
        DEEPSEEK_API_KEY: "test-key",
        AGENT_MAX_ROUNDS: "12",
        AGENT_MAX_TOOL_CALLS: "44",
        AGENT_MAX_DURATION_MS: "1000",
        AGENT_MODEL_IDLE_TIMEOUT_MS: "500",
        AGENT_MAX_REPEATED_TOOL_CALLS: "2",
        AGENT_MAX_TOOL_ERRORS: "4",
        AGENT_MAX_NO_PROGRESS_ROUNDS: "3"
      }
    });

    expect(config.loopBudget).toEqual({
      maxRounds: 12,
      maxToolCalls: 44,
      maxDurationMs: 1000,
      modelIdleTimeoutMs: 500,
      maxConsecutiveRepeatedToolCalls: 2,
      maxConsecutiveToolErrors: 4,
      maxNoProgressRounds: 3
    });
  });

  test("loads .env without writing dotenv logs into the TUI", async () => {
    const cwd = join(process.cwd(), ".tmp", crypto.randomUUID());
    await mkdir(cwd, { recursive: true });
    await writeFile(join(cwd, ".env"), "DEEPSEEK_API_KEY=test-key\n");
    await writeFile(
      join(cwd, "models.toml"),
      [
        'default_model = "fast"',
        "",
        "[models.fast]",
        'name = "fast"',
        'display_name = "Fast Model"',
        'api_model = "deepseek-chat"',
        'base_url = "https://api.deepseek.com/v1"',
        'api_key_env = "DEEPSEEK_API_KEY"',
        "supports_reasoning_effort = false",
        ""
      ].join("\n")
    );
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await loadRuntimeConfig({ cwd, env: {} });

    expect(log).not.toHaveBeenCalled();
  });
});
