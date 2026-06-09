import type {
  ChatMessage,
  ApprovalAction,
  DiffPreviewLine,
  ModelMessage,
  ModelStreamEvent,
  ModelConfig,
  NewSessionInput,
  PermissionAction,
  ReasoningEffort,
  SafetyLevel,
  SecurityMode,
  Session,
  SessionSummary,
  ToolCall,
  ToolDefinition
} from "./types.js";
import type { FileSessionStore } from "./session-store.js";
import type { PermissionEngine } from "./tools/permission-engine.js";
import type { ToolRegistry } from "./tools/tool-registry.js";
import { buildSystemPrompt } from "./prompts/system-prompt.js";

interface StreamChatInput {
  model: ModelConfig;
  messages: ModelMessage[];
  reasoningEffort?: ChatMessage["reasoningEffort"];
  tools?: ReturnType<ToolRegistry["toModelToolSchemas"]>;
}

interface ChatRuntimeOptions {
  store: FileSessionStore;
  models: Record<string, ModelConfig>;
  tools?: ToolRegistry;
  permissionEngine?: PermissionEngine;
  streamChat(input: StreamChatInput): AsyncGenerator<ModelStreamEvent>;
}

interface SendMessageInput {
  sessionId: string;
  content: string;
  approveToolCall?: (request: ToolApprovalRequest) => Promise<ToolApprovalDecision>;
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

export class ChatRuntime {
  private readonly maxToolRounds = 5;

  constructor(private readonly options: ChatRuntimeOptions) {}

  createSession(input: NewSessionInput): Promise<Session> {
    return this.options.store.createSession(input);
  }

  getSession(id: string): Promise<Session> {
    return this.options.store.getSession(id);
  }

  listSessions(): Promise<SessionSummary[]> {
    return this.options.store.listSessions();
  }

  updateSessionSettings(
    id: string,
    input: { modelName: string; reasoningEffort?: ReasoningEffort }
  ): Promise<Session> {
    return this.options.store.updateSessionSettings(id, input);
  }

  updateSessionSecurityMode(id: string, securityMode: SecurityMode): Promise<Session> {
    return this.options.store.updateSessionSecurityMode(id, securityMode);
  }

  ensureSessionSecurityPolicy(id: string): Promise<string> {
    return this.options.store.ensureSessionSecurityPolicy(id);
  }

  async *sendMessage(input: SendMessageInput): AsyncGenerator<RuntimeStreamEvent> {
    const userContent = input.content.trim();
    if (!userContent) {
      return;
    }

    await this.options.store.appendMessage(input.sessionId, {
      role: "user",
      content: userContent
    });

    const session = await this.options.store.getSession(input.sessionId);
    const model = this.options.models[session.modelName];
    if (!model) {
      throw new Error(`Session model is not configured: ${session.modelName}`);
    }

    const conversation = this.createConversation(session);

    for (let round = 0; round < this.maxToolRounds; round += 1) {
      const bufferedContent: string[] = [];
      let assistantMessage: ModelStreamEvent & { type: "assistant_message" } | undefined;

      for await (const event of this.options.streamChat({
        model,
        messages: conversation,
        tools: this.options.tools?.toModelToolSchemas(),
        reasoningEffort: session.reasoningEffort
      })) {
        if (event.type === "content_delta") {
          bufferedContent.push(event.content);
        } else {
          assistantMessage = event;
        }
      }

      if (!assistantMessage) {
        throw new Error("Model stream did not return an assistant message");
      }

      const toolCalls = assistantMessage.message.toolCalls;
      if (toolCalls.length === 0) {
        const assistantContent = assistantMessage.message.content || bufferedContent.join("");
        const chunks = bufferedContent.length > 0 ? bufferedContent : [assistantContent];
        for (const chunk of chunks) {
          if (chunk) {
            yield { type: "assistant_delta", content: chunk };
          }
        }
        await this.options.store.appendMessage(input.sessionId, {
          role: "assistant",
          content: assistantContent,
          modelName: model.name,
          reasoningEffort: session.reasoningEffort
        });
        return;
      }

      conversation.push({
        role: "assistant",
        content: assistantMessage.message.content,
        toolCalls
      });

      for (const toolCall of toolCalls) {
        yield* this.executeToolCall(input, conversation, toolCall, session.securityMode ?? "strict");
      }
    }

    throw new Error(`Tool call loop exceeded ${this.maxToolRounds} rounds`);
  }

  private createConversation(session: Session): ModelMessage[] {
    const tools = this.options.tools?.list() ?? [];
    return [
      { role: "system", content: buildSystemPrompt({ tools }) },
      ...session.messages.map((message): ModelMessage => ({
        role: message.role,
        content: message.content
      }))
    ];
  }

  private async *executeToolCall(
    input: SendMessageInput,
    conversation: ModelMessage[],
    toolCall: ToolCall,
    securityMode: SecurityMode
  ): AsyncGenerator<RuntimeStreamEvent> {
    await this.options.store.appendEvent(input.sessionId, {
      type: "tool_call_requested",
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      summary: summarizeToolArguments(toolCall.arguments)
    });

    let tool: ToolDefinition | undefined;
    try {
      tool = this.options.tools?.get(toolCall.name);
    } catch (error) {
      await this.options.store.appendEvent(input.sessionId, {
        type: "tool_call_failed",
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        reason: formatError(error)
      });
      conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: JSON.stringify({ error: formatError(error) })
      });
      return;
    }

    if (!tool) {
      const reason = `Tool registry is not configured: ${toolCall.name}`;
      await this.options.store.appendEvent(input.sessionId, {
        type: "tool_call_failed",
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        reason
      });
      conversation.push({ role: "tool", toolCallId: toolCall.id, content: JSON.stringify({ error: reason }) });
      return;
    }

    const effectiveSecurityMode = securityMode === "original" ? "strict" : securityMode;
    const initialDecision = this.options.permissionEngine?.decide(tool, toolCall.arguments, effectiveSecurityMode) ?? {
      action: "deny" as PermissionAction,
      safetyLevel: tool.safetyLevel,
      reason: "Permission engine is not configured"
    };
    const policyAllows =
      securityMode === "original" ? await this.isTrustedBySessionPolicy(input.sessionId, toolCall) : false;
    const finalAction =
      policyAllows
        ? "allow"
        : initialDecision.action === "ask"
          ? await this.resolveApproval(input, toolCall, initialDecision)
          : initialDecision.action;

    if (finalAction === "trust") {
      await this.options.store.trustToolCall(input.sessionId, {
        toolName: toolCall.name,
        target: trustedTargetForToolCall(toolCall)
      });
    }
    const permissionAction: PermissionAction =
      finalAction === "trust" ? "allow" : finalAction;

    await this.options.store.appendEvent(input.sessionId, {
      type: "permission_decided",
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      safetyLevel: initialDecision.safetyLevel,
      permissionAction,
      reason: policyAllows ? "Allowed by original session security policy" : initialDecision.reason
    });

    if (permissionAction === "deny") {
      conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: JSON.stringify({
          error: `Permission denied for ${toolCall.name}`,
          reason: initialDecision.reason
        })
      });
      return;
    }

    yield {
      type: "tool_status",
      toolName: tool.name,
      progressText: tool.progressText
    };
    await this.options.store.appendEvent(input.sessionId, {
      type: "tool_call_started",
      toolCallId: toolCall.id,
      toolName: tool.name
    });

    try {
      const result = await tool.execute(toolCall.arguments);
      await this.options.store.appendEvent(input.sessionId, {
        type: "tool_call_finished",
        toolCallId: toolCall.id,
        toolName: tool.name,
        summary: summarizeToolResult(result.content)
      });
      conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: result.content
      });
    } catch (error) {
      await this.options.store.appendEvent(input.sessionId, {
        type: "tool_call_failed",
        toolCallId: toolCall.id,
        toolName: tool.name,
        reason: formatError(error)
      });
      conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: JSON.stringify({ error: formatError(error) })
      });
    }
  }

  private async isTrustedBySessionPolicy(sessionId: string, toolCall: ToolCall): Promise<boolean> {
    const policy = await this.options.store.readSessionSecurityPolicy(sessionId);
    const target = trustedTargetForToolCall(toolCall);
    return policy.trustedTools.some((rule) => rule.toolName === toolCall.name && rule.target === target);
  }

  private async resolveApproval(
    input: SendMessageInput,
    toolCall: ToolCall,
    decision: { safetyLevel: SafetyLevel; reason: string }
  ): Promise<PermissionAction | "trust"> {
    if (!input.approveToolCall) {
      return "deny";
    }
    const result = await input.approveToolCall({
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      safetyLevel: decision.safetyLevel,
      reason: decision.reason,
      arguments: toolCall.arguments,
      preview: buildApprovalPreview(toolCall)
    });
    return result.action;
  }
}

function trustedTargetForToolCall(toolCall: ToolCall): string {
  const path = toolCall.arguments.path;
  if (typeof path === "string" && path.trim()) {
    return path.trim();
  }
  const command = toolCall.arguments.command;
  if (typeof command === "string" && command.trim()) {
    return [command, ...(Array.isArray(toolCall.arguments.args) ? toolCall.arguments.args : [])]
      .filter((item): item is string => typeof item === "string")
      .join(" ");
  }
  return JSON.stringify(toolCall.arguments);
}

function buildApprovalPreview(toolCall: ToolCall): DiffPreviewLine[] {
  switch (toolCall.name) {
    case "write_file":
      return [
        { kind: "context", text: String(toolCall.arguments.path ?? "unknown") },
        ...splitPreviewLines(String(toolCall.arguments.content ?? "")).map((text) => ({ kind: "add" as const, text }))
      ];
    case "edit_file":
      return [
        { kind: "context", text: String(toolCall.arguments.path ?? "unknown") },
        ...splitPreviewLines(String(toolCall.arguments.oldString ?? "")).map((text) => ({
          kind: "remove" as const,
          text
        })),
        ...splitPreviewLines(String(toolCall.arguments.newString ?? "")).map((text) => ({
          kind: "add" as const,
          text
        }))
      ];
    case "delete_path":
      return [{ kind: "remove", text: `delete ${String(toolCall.arguments.path ?? "unknown")}` }];
    default:
      return [{ kind: "context", text: JSON.stringify(toolCall.arguments) }];
  }
}

function splitPreviewLines(value: string): string[] {
  if (!value) {
    return [""];
  }
  return value.split(/\r?\n/).slice(0, 12);
}

function summarizeToolArguments(args: Record<string, unknown>): string {
  return truncate(JSON.stringify(args));
}

function summarizeToolResult(content: string): string {
  return truncate(content);
}

function truncate(value: string): string {
  return value.length > 500 ? `${value.slice(0, 500)}...` : value;
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
