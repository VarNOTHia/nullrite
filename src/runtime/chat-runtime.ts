import type {
  ModelMessage,
  ModelStreamEvent,
  ModelConfig,
  NewSessionInput,
  ReasoningEffort,
  SecurityMode,
  Session,
  SessionSummary
} from "./types.js";
import type { FileSessionStore } from "./session-store.js";
import type { PermissionEngine } from "./tools/permission-engine.js";
import type { ToolRegistry } from "./tools/tool-registry.js";
import { buildSystemPrompt } from "./prompts/system-prompt.js";
import { ToolCallingLoop } from "./loops/tool-calling-loop.js";
import type {
  AgentLoop,
  AgentLoopBudgetInput,
  RuntimeStreamEvent,
  StreamChatInput,
  ToolApprovalDecision,
  ToolApprovalRequest
} from "./loops/agent-loop.js";

interface ChatRuntimeOptions {
  store: FileSessionStore;
  models: Record<string, ModelConfig>;
  tools?: ToolRegistry;
  permissionEngine?: PermissionEngine;
  loop?: AgentLoop;
  loopBudget?: AgentLoopBudgetInput;
  streamChat(input: StreamChatInput): AsyncGenerator<ModelStreamEvent>;
}

interface SendMessageInput {
  sessionId: string;
  content: string;
  approveToolCall?: (request: ToolApprovalRequest) => Promise<ToolApprovalDecision>;
}

export type { RuntimeStreamEvent, ToolApprovalDecision, ToolApprovalRequest } from "./loops/agent-loop.js";

export class ChatRuntime {
  private readonly loop: AgentLoop;

  constructor(private readonly options: ChatRuntimeOptions) {
    this.loop =
      options.loop ??
      new ToolCallingLoop({
        store: options.store,
        tools: options.tools,
        permissionEngine: options.permissionEngine,
        budget: options.loopBudget,
        streamChat: options.streamChat
      });
  }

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

    const userMessage = await this.options.store.appendMessage(input.sessionId, {
      role: "user",
      content: userContent
    });
    yield await this.options.store.appendEvent(input.sessionId, {
      type: "session.message.appended",
      scope: "session",
      visibility: "audit",
      role: "user",
      messageId: userMessage.id,
      summary: summarizeMessage(userContent)
    });

    const session = await this.options.store.getSession(input.sessionId);
    const model = this.options.models[session.modelName];
    if (!model) {
      throw new Error(`Session model is not configured: ${session.modelName}`);
    }

    const conversation = this.createConversation(session);
    for await (const event of this.loop.run({
      sessionId: input.sessionId,
      session,
      model,
      conversation,
      approveToolCall: input.approveToolCall
    })) {
      yield event;
    }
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
}

function summarizeMessage(content: string): string {
  return content.length > 200 ? `${content.slice(0, 200)}...` : content;
}
