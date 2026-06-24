import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { parse } from "@iarna/toml";
import { config as loadDotEnv } from "dotenv";
import { STATE_DIR_NAME } from "../brand.js";
import type { AgentLoopBudget, ModelConfig, ReasoningEffort, RuntimeConfig, SecurityMode } from "./types.js";
import { defaultAgentLoopBudget } from "./loops/agent-loop.js";

interface LoadRuntimeConfigOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

interface TomlModel {
  name?: unknown;
  display_name?: unknown;
  api_model?: unknown;
  base_url?: unknown;
  api_key_env?: unknown;
  supports_reasoning_effort?: unknown;
  reasoning_efforts?: unknown;
  default_reasoning_effort?: unknown;
}

interface ModelsToml {
  default_model?: unknown;
  models?: Record<string, TomlModel>;
}

const reasoningEfforts = new Set<ReasoningEffort>([
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh"
]);

const securityModes = new Set<SecurityMode>(["strict", "balanced", "trusted", "original"]);

export async function loadRuntimeConfig(options: LoadRuntimeConfigOptions = {}): Promise<RuntimeConfig> {
  const cwd = options.cwd ?? process.cwd();
  const env = { ...process.env, ...options.env };
  loadDotEnv({ path: join(cwd, ".env"), processEnv: env, override: false, quiet: true });

  const rawToml = await readFile(join(cwd, "models.toml"), "utf8");
  const parsed = parse(rawToml) as ModelsToml;
  const defaultModelName = readRequiredString(parsed.default_model, "default_model");
  const modelEntries = parsed.models ?? {};

  const models = Object.fromEntries(
    Object.entries(modelEntries).map(([key, value]) => {
      const model = normalizeModelConfig(key, value, env);
      return [model.name, model];
    })
  );

  const defaultModel = models[defaultModelName];
  if (!defaultModel) {
    throw new Error(`models.toml default_model '${defaultModelName}' is not defined`);
  }

  const configuredSessionDir = env.SESSION_DIR?.trim();
  const sessionDir = configuredSessionDir
    ? resolveMaybeRelative(cwd, configuredSessionDir)
    : join(cwd, STATE_DIR_NAME, "sessions");
  const defaultSecurityMode = normalizeSecurityMode(env.SECURITY_MODE, "SECURITY_MODE");
  const loopBudget = normalizeLoopBudget(env);

  return {
    cwd,
    sessionDir,
    defaultSecurityMode,
    loopBudget,
    defaultModelName,
    defaultModel,
    models
  };
}

function normalizeLoopBudget(env: NodeJS.ProcessEnv): AgentLoopBudget {
  return {
    maxRounds: readOptionalPositiveInteger(env.AGENT_MAX_ROUNDS, "AGENT_MAX_ROUNDS") ?? defaultAgentLoopBudget.maxRounds,
    maxToolCalls:
      readOptionalPositiveInteger(env.AGENT_MAX_TOOL_CALLS, "AGENT_MAX_TOOL_CALLS") ??
      defaultAgentLoopBudget.maxToolCalls,
    maxDurationMs:
      readOptionalPositiveInteger(env.AGENT_MAX_DURATION_MS, "AGENT_MAX_DURATION_MS") ??
      defaultAgentLoopBudget.maxDurationMs,
    modelIdleTimeoutMs:
      readOptionalPositiveInteger(env.AGENT_MODEL_IDLE_TIMEOUT_MS, "AGENT_MODEL_IDLE_TIMEOUT_MS") ??
      defaultAgentLoopBudget.modelIdleTimeoutMs,
    maxConsecutiveRepeatedToolCalls:
      readOptionalPositiveInteger(env.AGENT_MAX_REPEATED_TOOL_CALLS, "AGENT_MAX_REPEATED_TOOL_CALLS") ??
      defaultAgentLoopBudget.maxConsecutiveRepeatedToolCalls,
    maxConsecutiveToolErrors:
      readOptionalPositiveInteger(env.AGENT_MAX_TOOL_ERRORS, "AGENT_MAX_TOOL_ERRORS") ??
      defaultAgentLoopBudget.maxConsecutiveToolErrors,
    maxNoProgressRounds:
      readOptionalPositiveInteger(env.AGENT_MAX_NO_PROGRESS_ROUNDS, "AGENT_MAX_NO_PROGRESS_ROUNDS") ??
      defaultAgentLoopBudget.maxNoProgressRounds
  };
}

function normalizeSecurityMode(value: unknown, fieldName: string): SecurityMode {
  if (value === undefined || value === "") {
    return "strict";
  }
  const mode = readRequiredString(value, fieldName) as SecurityMode;
  if (!securityModes.has(mode)) {
    throw new Error(`${fieldName} contains unsupported security mode '${mode}'`);
  }
  return mode;
}

function normalizeModelConfig(key: string, input: TomlModel, env: NodeJS.ProcessEnv): ModelConfig {
  const name = readOptionalString(input.name) ?? key;
  const apiKeyEnv = readRequiredString(input.api_key_env, `models.${key}.api_key_env`);
  const apiKey = env[apiKeyEnv]?.trim() ?? "";
  const supportsReasoningEffort = Boolean(input.supports_reasoning_effort);
  const efforts = normalizeReasoningEfforts(input.reasoning_efforts, `models.${key}.reasoning_efforts`);
  const defaultReasoningEffort = normalizeOptionalReasoningEffort(
    input.default_reasoning_effort,
    `models.${key}.default_reasoning_effort`
  );

  if (supportsReasoningEffort && efforts.length === 0) {
    throw new Error(`models.${key}.reasoning_efforts must be set when reasoning effort is supported`);
  }
  if (defaultReasoningEffort && !efforts.includes(defaultReasoningEffort)) {
    throw new Error(`models.${key}.default_reasoning_effort must be included in reasoning_efforts`);
  }

  return {
    name,
    displayName: readOptionalString(input.display_name) ?? name,
    apiModel: readRequiredString(input.api_model, `models.${key}.api_model`),
    baseUrl: readRequiredString(input.base_url, `models.${key}.base_url`).replace(/\/+$/, ""),
    apiKeyEnv,
    apiKey,
    supportsReasoningEffort,
    reasoningEfforts: supportsReasoningEffort ? efforts : undefined,
    defaultReasoningEffort: supportsReasoningEffort ? defaultReasoningEffort ?? efforts[0] : undefined
  };
}

function normalizeReasoningEfforts(value: unknown, fieldName: string): ReasoningEffort[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`${fieldName} must be an array`);
  }
  return value.map((item) => normalizeReasoningEffort(item, fieldName));
}

function normalizeOptionalReasoningEffort(value: unknown, fieldName: string): ReasoningEffort | undefined {
  return value === undefined ? undefined : normalizeReasoningEffort(value, fieldName);
}

function normalizeReasoningEffort(value: unknown, fieldName: string): ReasoningEffort {
  const effort = readRequiredString(value, fieldName) as ReasoningEffort;
  if (!reasoningEfforts.has(effort)) {
    throw new Error(`${fieldName} contains unsupported reasoning effort '${effort}'`);
  }
  return effort;
}

function readRequiredString(value: unknown, fieldName: string): string {
  const result = readOptionalString(value);
  if (!result) {
    throw new Error(`${fieldName} is required`);
  }
  return result;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readOptionalPositiveInteger(value: unknown, fieldName: string): number | undefined {
  const raw = readOptionalString(value);
  if (!raw) {
    return undefined;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${fieldName} must be a positive integer`);
  }
  return parsed;
}

function resolveMaybeRelative(cwd: string, target: string): string {
  return isAbsolute(target) ? target : resolve(cwd, target);
}
