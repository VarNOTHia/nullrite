import type { AgentLoopBudget, ToolCall } from "../types.js";
import {
  type AgentLoopBudgetInput,
  type LoopStop,
  normalizeAgentLoopBudget
} from "./agent-loop.js";

interface LoopGuardOptions {
  budget?: AgentLoopBudgetInput;
  now?: () => number;
}

export interface ToolCallOutcome {
  status: "success" | "error" | "denied";
}

export class LoopGuard {
  readonly budget: AgentLoopBudget;
  private readonly startedAt: number;
  private rounds = 0;
  private toolCalls = 0;
  private noProgressRounds = 0;
  private consecutiveToolErrors = 0;
  private lastToolSignature = "";
  private consecutiveRepeatedToolCalls = 0;
  private readonly now: () => number;

  constructor(options: LoopGuardOptions = {}) {
    this.budget = normalizeAgentLoopBudget(options.budget);
    this.now = options.now ?? Date.now;
    this.startedAt = this.now();
  }

  beforeModelRound(): LoopStop | undefined {
    const duration = this.now() - this.startedAt;
    if (duration >= this.budget.maxDurationMs) {
      return {
        code: "max_duration_reached",
        message: `Agent Loop 已运行 ${duration}ms，达到最大运行时间。`,
        canFinalize: true
      };
    }
    if (this.rounds >= this.budget.maxRounds) {
      return {
        code: "max_rounds_reached",
        message: `工具调用预算已耗尽：已完成 ${this.rounds} 轮模型调用。`,
        canFinalize: true
      };
    }
    if (this.toolCalls >= this.budget.maxToolCalls) {
      return {
        code: "max_tool_calls_reached",
        message: `工具调用预算已耗尽：已执行 ${this.toolCalls} 次工具调用。`,
        canFinalize: true
      };
    }
    if (this.noProgressRounds >= this.budget.maxNoProgressRounds) {
      return {
        code: "no_progress",
        message: `连续 ${this.noProgressRounds} 轮没有观察到有效进展。`,
        canFinalize: false
      };
    }
    return undefined;
  }

  recordModelRound(): void {
    this.rounds += 1;
  }

  beforeToolCall(toolCall: ToolCall): LoopStop | undefined {
    if (this.toolCalls >= this.budget.maxToolCalls) {
      return {
        code: "max_tool_calls_reached",
        message: `工具调用预算已耗尽：已执行 ${this.toolCalls} 次工具调用。`,
        canFinalize: true
      };
    }

    const signature = toolCallSignature(toolCall);
    if (signature === this.lastToolSignature) {
      this.consecutiveRepeatedToolCalls += 1;
    } else {
      this.lastToolSignature = signature;
      this.consecutiveRepeatedToolCalls = 1;
    }
    if (this.consecutiveRepeatedToolCalls >= this.budget.maxConsecutiveRepeatedToolCalls) {
      return {
        code: "repeated_tool_call",
        message: `检测到重复工具调用：${signature} 连续出现 ${this.consecutiveRepeatedToolCalls} 次。`,
        canFinalize: false
      };
    }

    this.toolCalls += 1;
    return undefined;
  }

  afterToolCall(outcome: ToolCallOutcome): LoopStop | undefined {
    if (outcome.status === "success") {
      this.consecutiveToolErrors = 0;
      this.noProgressRounds = 0;
      return undefined;
    }

    this.consecutiveToolErrors += 1;
    this.noProgressRounds += 1;
    if (this.consecutiveToolErrors >= this.budget.maxConsecutiveToolErrors) {
      return {
        code: "consecutive_tool_errors",
        message: `连续 ${this.consecutiveToolErrors} 次工具调用失败或被拒绝。`,
        canFinalize: false
      };
    }
    return undefined;
  }
}

export function toolCallSignature(toolCall: ToolCall): string {
  return `${toolCall.name}:${stableStringify(toolCall.arguments)}`;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
