import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { FileSessionStore } from "../src/runtime/session-store.js";

describe("FileSessionStore", () => {
  test("creates one directory per session and persists messages", async () => {
    const rootDir = join(process.cwd(), ".tmp", crypto.randomUUID(), "sessions");
    const store = new FileSessionStore(rootDir);

    const session = await store.createSession({
      modelName: "deepseek-chat",
      reasoningEffort: undefined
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
  });
});
