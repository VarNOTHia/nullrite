import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { FileSessionStore } from "../src/runtime/session-store.js";

describe("FileSessionStore", () => {
  test("creates one directory per session and persists messages", async () => {
    const rootDir = join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions");
    const store = new FileSessionStore(rootDir);

    const session = await store.createSession({
      modelName: "deepseek-chat",
      reasoningEffort: undefined,
      securityMode: "strict"
    });
    await store.appendMessage(session.id, {
      role: "user",
      content: "你好"
    });
    await store.appendMessage(session.id, {
      role: "assistant",
      content: "你好，我在。"
    });

    const loaded = await store.getSession(session.id);
    const raw = await readFile(join(rootDir, session.id, "session.json"), "utf8");

    expect(loaded.messages.map((message) => message.content)).toEqual(["你好", "你好，我在。"]);
    expect(JSON.parse(raw).id).toBe(session.id);
    expect(loaded.securityMode).toBe("strict");
  });

  test("lists sessions by updated time descending and restores settings", async () => {
    const rootDir = join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions");
    const store = new FileSessionStore(rootDir);

    const first = await store.createSession({ modelName: "deepseek-chat" });
    await new Promise((resolve) => setTimeout(resolve, 2));
    const second = await store.createSession({
      modelName: "deepseek-reasoner",
      reasoningEffort: "high"
    });

    const sessions = await store.listSessions();

    expect(sessions[0]?.id).toBe(second.id);
    expect(sessions[1]?.id).toBe(first.id);
    expect(sessions[0]?.modelName).toBe("deepseek-reasoner");
    expect(sessions[0]?.reasoningEffort).toBe("high");
    expect(sessions[0]?.securityMode).toBe("strict");
  });

  test("updates session security mode", async () => {
    const rootDir = join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions");
    const store = new FileSessionStore(rootDir);
    const session = await store.createSession({ modelName: "deepseek-chat" });

    const updated = await store.updateSessionSecurityMode(session.id, "trusted");

    expect(updated.securityMode).toBe("trusted");
    expect((await store.getSession(session.id)).securityMode).toBe("trusted");
  });

  test("persists custom trusted tool rules in a session security policy file", async () => {
    const rootDir = join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions");
    const store = new FileSessionStore(rootDir);
    const session = await store.createSession({ modelName: "deepseek-chat" });

    const updated = await store.trustToolCall(session.id, {
      toolName: "delete_path",
      target: "notes.md"
    });

    expect(updated.securityMode).toBe("original");
    expect(await store.readSessionSecurityPolicy(session.id)).toEqual({
      trustedTools: [{ toolName: "delete_path", target: "notes.md" }]
    });
    expect(store.securityPolicyPath(session.id)).toBe(join(rootDir, session.id, "security-policy.json"));
  });

  test("appends stable runtime events to the session event log", async () => {
    const rootDir = join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions");
    const store = new FileSessionStore(rootDir);
    const session = await store.createSession({ modelName: "deepseek-chat" });

    const event = await store.appendEvent(session.id, {
      type: "agent.loop.status",
      scope: "agent",
      visibility: "user",
      code: "max_rounds_reached",
      message: "工具调用预算已耗尽"
    });

    const loaded = await store.getSession(session.id);
    expect(event).toMatchObject({
      type: "agent.loop.status",
      scope: "agent",
      visibility: "user",
      sessionId: session.id,
      code: "max_rounds_reached"
    });
    expect(event.id).toEqual(expect.any(String));
    expect(event.createdAt).toEqual(expect.any(String));
    expect(loaded.events).toEqual([event]);
  });

  test("normalizes legacy sprint 2-4 tool events when loading sessions", async () => {
    const rootDir = join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions");
    const store = new FileSessionStore(rootDir);
    const sessionId = "legacy-session";
    const now = new Date().toISOString();
    await mkdir(join(rootDir, sessionId), { recursive: true });
    await writeFile(
      join(rootDir, sessionId, "session.json"),
      `${JSON.stringify(
        {
          id: sessionId,
          title: "Legacy",
          createdAt: now,
          updatedAt: now,
          modelName: "deepseek-chat",
          securityMode: "strict",
          messages: [],
          events: [
            {
              id: "old-tool-request",
              type: "tool_call_requested",
              createdAt: now,
              toolCallId: "call_1",
              toolName: "list_files",
              summary: "{\"path\":\".\"}"
            },
            {
              id: "old-permission",
              type: "permission_decided",
              createdAt: now,
              toolCallId: "call_1",
              toolName: "list_files",
              permissionAction: "allow"
            }
          ]
        },
        null,
        2
      )}\n`,
      "utf8"
    );

    const loaded = await store.getSession(sessionId);

    expect(loaded.events).toEqual([
      expect.objectContaining({
        id: "old-tool-request",
        type: "model.tool_call.requested",
        scope: "model",
        visibility: "audit",
        sessionId
      }),
      expect.objectContaining({
        id: "old-permission",
        type: "permission.decision.made",
        scope: "permission",
        visibility: "audit",
        sessionId,
        permissionAction: "allow"
      })
    ]);
  });
});
