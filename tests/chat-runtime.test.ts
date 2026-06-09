import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { ChatRuntime } from "../src/runtime/chat-runtime.js";
import { FileSessionStore } from "../src/runtime/session-store.js";
import type { ModelConfig } from "../src/runtime/types.js";
import { createDefaultToolRegistry } from "../src/runtime/tools/default-tools.js";
import { PermissionEngine } from "../src/runtime/tools/permission-engine.js";

const model: ModelConfig = {
  name: "deepseek-chat",
  displayName: "DeepSeek Chat",
  apiModel: "deepseek-chat",
  baseUrl: "https://example.test/v1",
  apiKeyEnv: "DEEPSEEK_API_KEY",
  apiKey: "test-key",
  supportsReasoningEffort: false
};

describe("ChatRuntime", () => {
  test("persists user message and completed assistant stream in one session", async () => {
    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name });
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      streamChat: async function* () {
        yield { type: "content_delta", content: "你" };
        yield { type: "content_delta", content: "好" };
        yield {
          type: "assistant_message",
          message: { role: "assistant", content: "你好", toolCalls: [] }
        };
      }
    });

    const chunks: string[] = [];
    for await (const chunk of runtime.sendMessage({
      sessionId: session.id,
      content: "hi"
    })) {
      if (chunk.type === "assistant_delta") {
        chunks.push(chunk.content);
      }
    }

    const loaded = await store.getSession(session.id);
    expect(chunks).toEqual(["你", "好"]);
    expect(loaded.messages.map((message) => [message.role, message.content])).toEqual([
      ["user", "hi"],
      ["assistant", "你好"]
    ]);
  });

  test("executes allowed tool calls and continues the model loop with hidden tool results", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });
    await writeFile(join(workspaceRoot, "alpha.txt"), "hello\n", "utf8");

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name });
    const registry = createDefaultToolRegistry({ workspaceRoot });
    const messagesByCall: unknown[] = [];
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: registry,
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      streamChat: async function* (input) {
        messagesByCall.push(input.messages);
        if (messagesByCall.length === 1) {
          yield {
            type: "assistant_message",
            message: {
              role: "assistant",
              content: "",
              toolCalls: [{ id: "call_1", name: "list_files", arguments: { path: "." } }]
            }
          };
          return;
        }
        yield { type: "content_delta", content: "当前目录有 1 个文件。" };
        yield {
          type: "assistant_message",
          message: { role: "assistant", content: "当前目录有 1 个文件。", toolCalls: [] }
        };
      }
    });

    const events = [];
    for await (const event of runtime.sendMessage({
      sessionId: session.id,
      content: "当前目录有多少个文件？"
    })) {
      events.push(event);
    }

    const loaded = await store.getSession(session.id);
    expect(events).toContainEqual({
      type: "tool_status",
      toolName: "list_files",
      progressText: "listing_files..."
    });
    expect(events).toContainEqual({ type: "assistant_delta", content: "当前目录有 1 个文件。" });
    expect(loaded.messages.map((message) => [message.role, message.content])).toEqual([
      ["user", "当前目录有多少个文件？"],
      ["assistant", "当前目录有 1 个文件。"]
    ]);
    expect(loaded.events?.map((event) => event.type)).toEqual([
      "tool_call_requested",
      "permission_decided",
      "tool_call_started",
      "tool_call_finished"
    ]);
    expect(JSON.stringify(messagesByCall[0])).toContain("本地 Agent Runtime TUI");
    expect(JSON.stringify(messagesByCall[1])).toContain("\"role\":\"tool\"");
    expect(JSON.stringify(messagesByCall[1])).toContain("alpha.txt");
  });

  test("asks for command approval and returns denial to the model without executing", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name });
    const registry = createDefaultToolRegistry({ workspaceRoot });
    const approvalRequests: unknown[] = [];
    const messagesByCall: unknown[] = [];
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: registry,
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      streamChat: async function* (input) {
        messagesByCall.push(input.messages);
        if (messagesByCall.length === 1) {
          yield {
            type: "assistant_message",
            message: {
              role: "assistant",
              content: "",
              toolCalls: [
                {
                  id: "call_1",
                  name: "command_eval",
                  arguments: { command: "bun", args: ["test"] }
                }
              ]
            }
          };
          return;
        }
        yield { type: "content_delta", content: "命令执行已被拒绝。" };
        yield {
          type: "assistant_message",
          message: { role: "assistant", content: "命令执行已被拒绝。", toolCalls: [] }
        };
      }
    });

    const events = [];
    for await (const event of runtime.sendMessage({
      sessionId: session.id,
      content: "运行测试",
      approveToolCall: async (request) => {
        approvalRequests.push(request);
        return { approved: false };
      }
    })) {
      events.push(event);
    }

    const loaded = await store.getSession(session.id);
    expect(approvalRequests).toEqual([
      expect.objectContaining({ toolName: "command_eval", safetyLevel: "S3" })
    ]);
    expect(events).toEqual([{ type: "assistant_delta", content: "命令执行已被拒绝。" }]);
    expect(loaded.events?.map((event) => [event.type, event.permissionAction])).toEqual([
      ["tool_call_requested", undefined],
      ["permission_decided", "deny"]
    ]);
    expect(JSON.stringify(messagesByCall[1])).toContain("Permission denied for command_eval");
  });

  test("fails closed when tools are configured without a permission engine", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name });
    const registry = createDefaultToolRegistry({ workspaceRoot });
    const messagesByCall: unknown[] = [];
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: registry,
      streamChat: async function* (input) {
        messagesByCall.push(input.messages);
        if (messagesByCall.length === 1) {
          yield {
            type: "assistant_message",
            message: {
              role: "assistant",
              content: "",
              toolCalls: [{ id: "call_1", name: "command_eval", arguments: { command: "pwd" } }]
            }
          };
          return;
        }
        yield { type: "content_delta", content: "权限引擎未配置，工具调用已被拒绝。" };
        yield {
          type: "assistant_message",
          message: {
            role: "assistant",
            content: "权限引擎未配置，工具调用已被拒绝。",
            toolCalls: []
          }
        };
      }
    });

    const events = [];
    for await (const event of runtime.sendMessage({
      sessionId: session.id,
      content: "pwd"
    })) {
      events.push(event);
    }

    const loaded = await store.getSession(session.id);
    expect(events).toEqual([{ type: "assistant_delta", content: "权限引擎未配置，工具调用已被拒绝。" }]);
    expect(loaded.events?.map((event) => [event.type, event.permissionAction])).toEqual([
      ["tool_call_requested", undefined],
      ["permission_decided", "deny"]
    ]);
  });
});
