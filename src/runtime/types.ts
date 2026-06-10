export type ChatRole = "system" | "user" | "assistant";

export type ReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

export type SafetyLevel = "S0" | "S1" | "S2" | "S3" | "S4";

export type PermissionAction = "allow" | "ask" | "deny";

export type SecurityMode = "strict" | "balanced" | "trusted" | "original";

export type ApprovalAction = "allow" | "deny" | "trust";

export type DiffPreviewKind = "add" | "remove" | "context";

export interface DiffPreviewLine {
  kind: DiffPreviewKind;
  text: string;
}

export interface PermissionDecision {
  action: PermissionAction;
  safetyLevel: SafetyLevel;
  reason: string;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolExecutionResult {
  content: string;
  metadata?: Record<string, unknown>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  safetyLevel: SafetyLevel;
  progressText: string;
  resultVisibility: "hidden" | "visible";
  execute(args: Record<string, unknown>): Promise<ToolExecutionResult>;
}

export interface ModelToolSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export type ModelMessage =
  | {
      role: "system" | "user";
      content: string;
    }
  | {
      role: "assistant";
      content: string;
      toolCalls?: ToolCall[];
    }
  | {
      role: "tool";
      toolCallId: string;
      content: string;
    };

export interface AssistantModelMessage {
  role: "assistant";
  content: string;
  toolCalls: ToolCall[];
}

export type ModelStreamEvent =
  | {
      type: "content_delta";
      content: string;
    }
  | {
      type: "assistant_message";
      message: AssistantModelMessage;
    };

export type SessionEventType =
  | "tool_call_requested"
  | "permission_decided"
  | "tool_call_started"
  | "tool_call_finished"
  | "tool_call_failed";

export interface SessionEvent {
  id: string;
  type: SessionEventType;
  createdAt: string;
  toolCallId?: string;
  toolName?: string;
  safetyLevel?: SafetyLevel;
  permissionAction?: PermissionAction;
  reason?: string;
  summary?: string;
}

export interface TrustedToolRule {
  toolName: string;
  target: string;
}

export interface SessionSecurityPolicy {
  trustedTools: TrustedToolRule[];
}

export type AppendSessionEventInput = Omit<SessionEvent, "id" | "createdAt">;

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  modelName?: string;
  reasoningEffort?: ReasoningEffort;
}

export interface ModelConfig {
  name: string;
  displayName: string;
  apiModel: string;
  baseUrl: string;
  apiKeyEnv: string;
  apiKey: string;
  supportsReasoningEffort: boolean;
  reasoningEfforts?: ReasoningEffort[];
  defaultReasoningEffort?: ReasoningEffort;
}

export interface AgentLoopBudget {
  maxRounds: number;
  maxToolCalls: number;
  maxDurationMs: number;
  modelIdleTimeoutMs: number;
  maxConsecutiveRepeatedToolCalls: number;
  maxConsecutiveToolErrors: number;
  maxNoProgressRounds: number;
}

export interface RuntimeConfig {
  cwd: string;
  sessionDir: string;
  defaultSecurityMode: SecurityMode;
  loopBudget: AgentLoopBudget;
  defaultModelName: string;
  defaultModel: ModelConfig;
  models: Record<string, ModelConfig>;
}

export interface Session {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  modelName: string;
  reasoningEffort?: ReasoningEffort;
  securityMode: SecurityMode;
  messages: ChatMessage[];
  events?: SessionEvent[];
}

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  modelName: string;
  reasoningEffort?: ReasoningEffort;
  securityMode: SecurityMode;
}

export interface NewSessionInput {
  modelName: string;
  reasoningEffort?: ReasoningEffort;
  securityMode?: SecurityMode;
}

export interface AppendMessageInput {
  role: ChatRole;
  content: string;
  modelName?: string;
  reasoningEffort?: ReasoningEffort;
}
