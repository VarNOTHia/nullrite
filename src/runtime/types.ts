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

export type RuntimeEventScope = "session" | "model" | "agent" | "tool" | "permission";

export type RuntimeEventVisibility = "user" | "model" | "audit";

export type ToolObservationStatus = "success" | "error" | "denied";

export type RuntimeEventType =
  | "session.message.appended"
  | "model.request.started"
  | "model.message.completed"
  | "model.text.delta"
  | "model.tool_call.requested"
  | "permission.decision.made"
  | "tool.status.changed"
  | "tool.call.started"
  | "tool.call.completed"
  | "tool.call.failed"
  | "tool.observation.created"
  | "agent.loop.status";

export interface RuntimeEvent {
  id: string;
  type: RuntimeEventType;
  scope: RuntimeEventScope;
  visibility: RuntimeEventVisibility;
  sessionId: string;
  createdAt: string;
  role?: ChatRole;
  messageId?: string;
  message?: string;
  content?: string;
  modelName?: string;
  apiModel?: string;
  round?: number;
  phase?: "tool_loop" | "finalize";
  toolsEnabled?: boolean;
  toolCount?: number;
  toolCallId?: string;
  toolName?: string;
  toolArguments?: Record<string, unknown>;
  safetyLevel?: SafetyLevel;
  permissionAction?: PermissionAction;
  observationStatus?: ToolObservationStatus;
  observation?: string;
  progressText?: string;
  code?: string;
  reason?: string;
  summary?: string;
}

export type SessionEvent = RuntimeEvent;

export interface TrustedToolRule {
  toolName: string;
  target: string;
}

export interface SessionSecurityPolicy {
  trustedTools: TrustedToolRule[];
}

export type AppendSessionEventInput = Omit<RuntimeEvent, "id" | "createdAt" | "sessionId">;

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
