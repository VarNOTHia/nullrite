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
        return { action: "deny" };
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

  test("trusts a tool call by writing an original session policy", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });
    await writeFile(join(workspaceRoot, "note.md"), "remove me", "utf8");

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name, securityMode: "strict" });
    const registry = createDefaultToolRegistry({ workspaceRoot });
    const approvalRequests: unknown[] = [];
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: registry,
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      streamChat: async function* (input) {
        if (input.messages.some((message) => message.role === "tool")) {
          yield { type: "content_delta", content: "已移入回收站。" };
          yield {
            type: "assistant_message",
            message: { role: "assistant", content: "已移入回收站。", toolCalls: [] }
          };
          return;
        }
        yield {
          type: "assistant_message",
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "call_1", name: "delete_path", arguments: { path: "note.md" } }]
          }
        };
      }
    });

    for await (const _event of runtime.sendMessage({
      sessionId: session.id,
      content: "删除 note.md",
      approveToolCall: async (request) => {
        approvalRequests.push(request);
        return { action: "trust" };
      }
    })) {
      // Drain events.
    }

    expect(approvalRequests).toEqual([
      expect.objectContaining({
        toolName: "delete_path",
        preview: expect.arrayContaining([expect.objectContaining({ kind: "remove", text: "delete note.md" })])
      })
    ]);
    expect((await store.getSession(session.id)).securityMode).toBe("original");
    expect(await store.readSessionSecurityPolicy(session.id)).toEqual({
      trustedTools: [{ toolName: "delete_path", target: "note.md" }]
    });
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

  test("uses session security mode when deciding modifying tool approval", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name, securityMode: "balanced" });
    const registry = createDefaultToolRegistry({ workspaceRoot });
    const approvalRequests: unknown[] = [];
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: registry,
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      streamChat: async function* (input) {
        if (input.messages.some((message) => message.role === "tool")) {
          yield { type: "content_delta", content: "已写入。" };
          yield {
            type: "assistant_message",
            message: { role: "assistant", content: "已写入。", toolCalls: [] }
          };
          return;
        }
        yield {
          type: "assistant_message",
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "call_1", name: "write_file", arguments: { path: "hello.txt", content: "hello" } }]
          }
        };
      }
    });

    const events = [];
    for await (const event of runtime.sendMessage({
      sessionId: session.id,
      content: "写入 hello.txt",
      approveToolCall: async (request) => {
        approvalRequests.push(request);
        return { action: "allow" };
      }
    })) {
      events.push(event);
    }

    expect(approvalRequests).toEqual([]);
    expect(events).toContainEqual({ type: "tool_status", toolName: "write_file", progressText: "writing_file..." });
    expect((await store.getSession(session.id)).events?.find((event) => event.type === "permission_decided")).toMatchObject({
      permissionAction: "allow"
    });
  });

  test("allows original trusted tool calls without asking again", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });
    await writeFile(join(workspaceRoot, "note.md"), "remove me", "utf8");

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name, securityMode: "original" });
    await store.trustToolCall(session.id, { toolName: "delete_path", target: "note.md" });
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: createDefaultToolRegistry({ workspaceRoot }),
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      streamChat: async function* (input) {
        if (input.messages.some((message) => message.role === "tool")) {
          yield { type: "content_delta", content: "ok" };
          yield { type: "assistant_message", message: { role: "assistant", content: "ok", toolCalls: [] } };
          return;
        }
        yield {
          type: "assistant_message",
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "call_1", name: "delete_path", arguments: { path: "note.md" } }]
          }
        };
      }
    });

    const approvalRequests: unknown[] = [];
    for await (const _event of runtime.sendMessage({
      sessionId: session.id,
      content: "delete",
      approveToolCall: async (request) => {
        approvalRequests.push(request);
        return { action: "deny" };
      }
    })) {
      // Drain events.
    }

    expect(approvalRequests).toEqual([]);
  });

  test("continues normal tool calling beyond the old five round demo limit", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(join(workspaceRoot, "a", "b", "c", "d", "e", "f"), { recursive: true });

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name });
    const registry = createDefaultToolRegistry({ workspaceRoot });
    const requestedPaths = [".", "a", "a/b", "a/b/c", "a/b/c/d", "a/b/c/d/e"];
    let modelCalls = 0;
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: registry,
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      streamChat: async function* () {
        const path = requestedPaths[modelCalls];
        modelCalls += 1;
        if (path) {
          yield {
            type: "assistant_message",
            message: {
              role: "assistant",
              content: "",
              toolCalls: [{ id: `call_${modelCalls}`, name: "list_files", arguments: { path } }]
            }
          };
          return;
        }
        yield { type: "content_delta", content: "探索完成。" };
        yield {
          type: "assistant_message",
          message: { role: "assistant", content: "探索完成。", toolCalls: [] }
        };
      }
    });

    const events = await drainRuntime(runtime.sendMessage({ sessionId: session.id, content: "逐层查看目录" }));

    expect(events).toContainEqual({ type: "assistant_delta", content: "探索完成。" });
    expect(modelCalls).toBe(7);
  });

  test("stops repeated identical tool calls before the hard round budget", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name });
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: createDefaultToolRegistry({ workspaceRoot }),
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      loopBudget: {
        maxRounds: 40,
        maxConsecutiveRepeatedToolCalls: 3
      },
      streamChat: async function* () {
        yield {
          type: "assistant_message",
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{ id: crypto.randomUUID(), name: "list_files", arguments: { path: "." } }]
          }
        };
      }
    });

    await expect(drainRuntime(runtime.sendMessage({ sessionId: session.id, content: "一直列目录" }))).rejects.toThrow(
      "repeated_tool_call"
    );
  });

  test("finalizes without tools when the round budget is reached", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(workspaceRoot, { recursive: true });

    const store = new FileSessionStore(join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions"));
    const session = await store.createSession({ modelName: model.name });
    const toolAvailabilityByCall: Array<unknown> = [];
    const runtime = new ChatRuntime({
      store,
      models: { [model.name]: model },
      tools: createDefaultToolRegistry({ workspaceRoot }),
      permissionEngine: new PermissionEngine({ workspaceRoot }),
      loopBudget: {
        maxRounds: 1
      },
      streamChat: async function* (input) {
        toolAvailabilityByCall.push(input.tools);
        if (toolAvailabilityByCall.length === 1) {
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
        expect(input.tools).toBeUndefined();
        expect(JSON.stringify(input.messages)).toContain("工具调用预算已耗尽");
        yield { type: "content_delta", content: "已停止并总结。" };
        yield {
          type: "assistant_message",
          message: { role: "assistant", content: "已停止并总结。", toolCalls: [] }
        };
      }
    });

    const events = await drainRuntime(runtime.sendMessage({ sessionId: session.id, content: "列目录后总结" }));

    expect(events).toContainEqual({
      type: "loop_status",
      code: "max_rounds_reached",
      message: expect.stringContaining("工具调用预算已耗尽")
    });
    expect(events).toContainEqual({ type: "assistant_delta", content: "已停止并总结。" });
    expect(toolAvailabilityByCall).toHaveLength(2);
  });
});

async function drainRuntime<T>(stream: AsyncGenerator<T>): Promise<T[]> {
  const events: T[] = [];
  for await (const event of stream) {
    events.push(event);
  }
  return events;
}
