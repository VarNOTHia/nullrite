import type {
  ApprovalAction,
  AgentLoopBudget,
  ChatMessage,
  DiffPreviewLine,
  ModelConfig,
  ModelMessage,
  ModelStreamEvent,
  ModelToolSchema,
  SafetyLevel,
  Session
} from "../types.js";

export interface StreamChatInput {
  model: ModelConfig;
  messages: ModelMessage[];
  reasoningEffort?: ChatMessage["reasoningEffort"];
  tools?: ModelToolSchema[];
}

export type RuntimeStreamEvent =
  | {
      type: "assistant_delta";
      content: string;
    }
  | {
      type: "tool_status";
      toolName: string;
      progressText: string;
    }
  | {
      type: "loop_status";
      code: LoopStopCode;
      message: string;
    };

export interface ToolApprovalRequest {
  toolCallId: string;
  toolName: string;
  safetyLevel: SafetyLevel;
  reason: string;
  arguments: Record<string, unknown>;
  preview: DiffPreviewLine[];
}

export interface ToolApprovalDecision {
  action: ApprovalAction;
}

export interface AgentLoopRunInput {
  sessionId: string;
  session: Session;
  model: ModelConfig;
  conversation: ModelMessage[];
  approveToolCall?: (request: ToolApprovalRequest) => Promise<ToolApprovalDecision>;
}

export interface AgentLoop {
  run(input: AgentLoopRunInput): AsyncGenerator<RuntimeStreamEvent>;
}

export type LoopStopCode =
  | "max_rounds_reached"
  | "max_tool_calls_reached"
  | "max_duration_reached"
  | "model_idle_timeout"
  | "repeated_tool_call"
  | "consecutive_tool_errors"
  | "no_progress";

export interface LoopStop {
  code: LoopStopCode;
  message: string;
  canFinalize: boolean;
}

export type AgentLoopBudgetInput = Partial<AgentLoopBudget>;

export const defaultAgentLoopBudget: AgentLoopBudget = {
  maxRounds: 40,
  maxToolCalls: 160,
  maxDurationMs: 10 * 60 * 1000,
  modelIdleTimeoutMs: 120 * 1000,
  maxConsecutiveRepeatedToolCalls: 3,
  maxConsecutiveToolErrors: 3,
  maxNoProgressRounds: 6
};

export function normalizeAgentLoopBudget(input: AgentLoopBudgetInput = {}): AgentLoopBudget {
  return {
    ...defaultAgentLoopBudget,
    ...input
  };
}

export class AgentLoopStoppedError extends Error {
  constructor(readonly stop: LoopStop) {
    super(`Agent loop stopped: ${stop.code}. ${stop.message}`);
    this.name = "AgentLoopStoppedError";
  }
}
