import type {
  AppendSessionEventInput,
  DiffPreviewLine,
  ModelMessage,
  ModelStreamEvent,
  PermissionAction,
  SecurityMode,
  ToolCall,
  ToolDefinition
} from "../types.js";
import type { FileSessionStore } from "../session-store.js";
import type { PermissionEngine } from "../tools/permission-engine.js";
import type { ToolRegistry } from "../tools/tool-registry.js";
import {
  AgentLoopStoppedError,
  type AgentLoop,
  type AgentLoopBudgetInput,
  type AgentLoopRunInput,
  type LoopStop,
  type RuntimeStreamEvent,
  type StreamChatInput
} from "./agent-loop.js";
import { LoopGuard, type ToolCallOutcome } from "./loop-guard.js";
import { createRuntimeEvent } from "../runtime-events.js";

interface ToolCallingLoopOptions {
  store: FileSessionStore;
  tools?: ToolRegistry;
  permissionEngine?: PermissionEngine;
  budget?: AgentLoopBudgetInput;
  now?: () => number;
  streamChat(input: StreamChatInput): AsyncGenerator<ModelStreamEvent>;
}

interface AssistantRound {
  content: string;
  chunks: string[];
  toolCalls: ToolCall[];
}

export class ToolCallingLoop implements AgentLoop {
  constructor(private readonly options: ToolCallingLoopOptions) {}

  async *run(input: AgentLoopRunInput): AsyncGenerator<RuntimeStreamEvent> {
    const guard = new LoopGuard({ budget: this.options.budget, now: this.options.now });
    let round = 0;

    while (true) {
      const stop = guard.beforeModelRound();
      if (stop) {
        if (!stop.canFinalize) {
          throw new AgentLoopStoppedError(stop);
        }
        yield await this.appendRuntimeEvent(input, {
          type: "agent.loop.status",
          scope: "agent",
          visibility: "user",
          code: stop.code,
          message: stop.message
        });
        yield* this.finalizeOnly(input, stop);
        return;
      }

      const currentRound = round + 1;
      yield await this.appendRuntimeEvent(input, {
        type: "model.request.started",
        scope: "model",
        visibility: "audit",
        modelName: input.model.name,
        apiModel: input.model.apiModel,
        round: currentRound,
        phase: "tool_loop",
        toolsEnabled: Boolean(this.options.tools),
        toolCount: this.options.tools?.list().length ?? 0
      });
      const assistantRound = await this.requestAssistantRound({
        model: input.model,
        messages: input.conversation,
        tools: this.options.tools?.toModelToolSchemas(),
        reasoningEffort: input.session.reasoningEffort
      });
      round = currentRound;
      guard.recordModelRound();
      yield await this.appendRuntimeEvent(input, {
        type: "model.message.completed",
        scope: "model",
        visibility: "audit",
        modelName: input.model.name,
        round,
        phase: "tool_loop",
        content: assistantRound.content,
        toolCount: assistantRound.toolCalls.length,
        summary: summarizeMessage(assistantRound.content)
      });

      if (assistantRound.toolCalls.length === 0) {
        yield* this.emitAndPersistFinalAssistant(input, assistantRound);
        return;
      }

      input.conversation.push({
        role: "assistant",
        content: assistantRound.content,
        toolCalls: assistantRound.toolCalls
      });

      for (const toolCall of assistantRound.toolCalls) {
        const toolStop = guard.beforeToolCall(toolCall);
        if (toolStop) {
          if (toolStop.canFinalize) {
            yield await this.appendRuntimeEvent(input, {
              type: "agent.loop.status",
              scope: "agent",
              visibility: "user",
              code: toolStop.code,
              message: toolStop.message
            });
            yield* this.finalizeOnly(input, toolStop);
            return;
          }
          throw new AgentLoopStoppedError(toolStop);
        }
        const outcome = yield* this.executeToolCall(input, toolCall, input.session.securityMode ?? "strict");
        const outcomeStop = guard.afterToolCall(outcome);
        if (outcomeStop) {
          throw new AgentLoopStoppedError(outcomeStop);
        }
      }
    }
  }

  private async requestAssistantRound(input: StreamChatInput): Promise<AssistantRound> {
    const chunks: string[] = [];
    let assistantMessage: ModelStreamEvent & { type: "assistant_message" } | undefined;
    const iterator = this.options.streamChat(input)[Symbol.asyncIterator]();

    while (true) {
      const next = await nextWithIdleTimeout(iterator, this.options.budget?.modelIdleTimeoutMs);
      if (next.done) {
        break;
      }
      const event = next.value;
      if (event.type === "content_delta") {
        chunks.push(event.content);
      } else {
        assistantMessage = event;
      }
    }

    if (!assistantMessage) {
      throw new Error("Model stream did not return an assistant message");
    }

    return {
      content: assistantMessage.message.content || chunks.join(""),
      chunks,
      toolCalls: assistantMessage.message.toolCalls
    };
  }

  private async *finalizeOnly(
    input: AgentLoopRunInput,
    stop: LoopStop
  ): AsyncGenerator<RuntimeStreamEvent> {
    const finalConversation: ModelMessage[] = [
      ...input.conversation,
      {
        role: "system",
        content: [
          `工具调用预算已耗尽或 Agent Loop 已停止：${stop.code}。`,
          stop.message,
          "你不能继续调用工具。请只总结已经完成的事情、当前停止原因，以及建议用户下一步怎么做。"
        ].join("\n")
      }
    ];
    yield await this.appendRuntimeEvent(input, {
      type: "model.request.started",
      scope: "model",
      visibility: "audit",
      modelName: input.model.name,
      apiModel: input.model.apiModel,
      phase: "finalize",
      toolsEnabled: false,
      toolCount: 0
    });
    const assistantRound = await this.requestAssistantRound({
      model: input.model,
      messages: finalConversation,
      reasoningEffort: input.session.reasoningEffort
    });
    if (assistantRound.toolCalls.length > 0) {
      throw new AgentLoopStoppedError({
        code: stop.code,
        message: `${stop.message} Finalize-only 阶段仍然请求工具，已强制停止。`,
        canFinalize: false
      });
    }
    yield await this.appendRuntimeEvent(input, {
      type: "model.message.completed",
      scope: "model",
      visibility: "audit",
      modelName: input.model.name,
      phase: "finalize",
      content: assistantRound.content,
      toolCount: 0,
      summary: summarizeMessage(assistantRound.content)
    });
    yield* this.emitAndPersistFinalAssistant(input, assistantRound);
  }

  private async *emitAndPersistFinalAssistant(
    input: AgentLoopRunInput,
    assistantRound: AssistantRound
  ): AsyncGenerator<RuntimeStreamEvent> {
    const chunks = assistantRound.chunks.length > 0 ? assistantRound.chunks : [assistantRound.content];
    for (const chunk of chunks) {
      if (chunk) {
        yield this.createRuntimeEvent(input, {
          type: "model.text.delta",
          scope: "model",
          visibility: "user",
          content: chunk
        });
      }
    }
    const assistantMessage = await this.options.store.appendMessage(input.sessionId, {
      role: "assistant",
      content: assistantRound.content,
      modelName: input.model.name,
      reasoningEffort: input.session.reasoningEffort
    });
    yield await this.appendRuntimeEvent(input, {
      type: "session.message.appended",
      scope: "session",
      visibility: "audit",
      role: "assistant",
      messageId: assistantMessage.id,
      modelName: input.model.name,
      summary: summarizeMessage(assistantRound.content)
    });
  }

  private async *executeToolCall(
    input: AgentLoopRunInput,
    toolCall: ToolCall,
    securityMode: SecurityMode
  ): AsyncGenerator<RuntimeStreamEvent, ToolCallOutcome> {
    yield await this.appendRuntimeEvent(input, {
      type: "model.tool_call.requested",
      scope: "model",
      visibility: "audit",
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      toolArguments: toolCall.arguments,
      summary: summarizeToolArguments(toolCall.arguments)
    });

    let tool: ToolDefinition | undefined;
    try {
      tool = this.options.tools?.get(toolCall.name);
    } catch (error) {
      const observation = JSON.stringify({ error: formatError(error) });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.call.failed",
        scope: "tool",
        visibility: "audit",
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        reason: formatError(error)
      });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.observation.created",
        scope: "tool",
        visibility: "model",
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        observationStatus: "error",
        observation,
        reason: formatError(error)
      });
      input.conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: observation
      });
      return { status: "error" };
    }

    if (!tool) {
      const reason = `Tool registry is not configured: ${toolCall.name}`;
      const observation = JSON.stringify({ error: reason });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.call.failed",
        scope: "tool",
        visibility: "audit",
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        reason
      });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.observation.created",
        scope: "tool",
        visibility: "model",
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        observationStatus: "error",
        observation,
        reason
      });
      input.conversation.push({ role: "tool", toolCallId: toolCall.id, content: observation });
      return { status: "error" };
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
    const permissionAction: PermissionAction = finalAction === "trust" ? "allow" : finalAction;

    yield await this.appendRuntimeEvent(input, {
      type: "permission.decision.made",
      scope: "permission",
      visibility: "audit",
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      safetyLevel: initialDecision.safetyLevel,
      permissionAction,
      reason: policyAllows ? "Allowed by original session security policy" : initialDecision.reason
    });

    if (permissionAction === "deny") {
      const observation = JSON.stringify({
        error: `Permission denied for ${toolCall.name}`,
        reason: initialDecision.reason
      });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.observation.created",
        scope: "tool",
        visibility: "model",
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        observationStatus: "denied",
        observation,
        reason: initialDecision.reason
      });
      input.conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: observation
      });
      return { status: "denied" };
    }

    yield this.createRuntimeEvent(input, {
      type: "tool.status.changed",
      scope: "tool",
      visibility: "user",
      toolCallId: toolCall.id,
      toolName: tool.name,
      progressText: tool.progressText
    });
    yield await this.appendRuntimeEvent(input, {
      type: "tool.call.started",
      scope: "tool",
      visibility: "audit",
      toolCallId: toolCall.id,
      toolName: tool.name
    });

    try {
      const result = await tool.execute(toolCall.arguments);
      yield await this.appendRuntimeEvent(input, {
        type: "tool.call.completed",
        scope: "tool",
        visibility: "audit",
        toolCallId: toolCall.id,
        toolName: tool.name,
        summary: summarizeToolResult(result.content)
      });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.observation.created",
        scope: "tool",
        visibility: "model",
        toolCallId: toolCall.id,
        toolName: tool.name,
        observationStatus: "success",
        observation: result.content,
        summary: summarizeToolResult(result.content)
      });
      input.conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: result.content
      });
      return { status: "success" };
    } catch (error) {
      const observation = JSON.stringify({ error: formatError(error) });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.call.failed",
        scope: "tool",
        visibility: "audit",
        toolCallId: toolCall.id,
        toolName: tool.name,
        reason: formatError(error)
      });
      yield await this.appendRuntimeEvent(input, {
        type: "tool.observation.created",
        scope: "tool",
        visibility: "model",
        toolCallId: toolCall.id,
        toolName: tool.name,
        observationStatus: "error",
        observation,
        reason: formatError(error)
      });
      input.conversation.push({
        role: "tool",
        toolCallId: toolCall.id,
        content: observation
      });
      return { status: "error" };
    }
  }

  private createRuntimeEvent(
    input: AgentLoopRunInput,
    event: AppendSessionEventInput
  ): RuntimeStreamEvent {
    return createRuntimeEvent(input.sessionId, event);
  }

  private appendRuntimeEvent(
    input: AgentLoopRunInput,
    event: AppendSessionEventInput
  ): Promise<RuntimeStreamEvent> {
    return this.options.store.appendEvent(input.sessionId, event);
  }

  private async isTrustedBySessionPolicy(sessionId: string, toolCall: ToolCall): Promise<boolean> {
    const policy = await this.options.store.readSessionSecurityPolicy(sessionId);
    const target = trustedTargetForToolCall(toolCall);
    return policy.trustedTools.some((rule) => rule.toolName === toolCall.name && rule.target === target);
  }

  private async resolveApproval(
    input: AgentLoopRunInput,
    toolCall: ToolCall,
    decision: { safetyLevel: ToolDefinition["safetyLevel"]; reason: string }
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

async function nextWithIdleTimeout<T>(
  iterator: AsyncIterator<T>,
  timeoutMs = 120 * 1000
): Promise<IteratorResult<T>> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      iterator.next(),
      new Promise<IteratorResult<T>>((_, reject) => {
        timeout = setTimeout(() => {
          void iterator.return?.();
          reject(
            new AgentLoopStoppedError({
              code: "model_idle_timeout",
              message: `模型在 ${timeoutMs}ms 内没有返回新的流式事件。`,
              canFinalize: false
            })
          );
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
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

function summarizeMessage(content: string): string {
  return truncate(content);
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
