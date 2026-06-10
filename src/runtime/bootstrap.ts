import { ChatRuntime } from "./chat-runtime.js";
import { loadRuntimeConfig } from "./config.js";
import { OpenAICompatibleClient } from "./openai-compatible-client.js";
import { FileSessionStore } from "./session-store.js";
import { createDefaultToolRegistry } from "./tools/default-tools.js";
import { PermissionEngine } from "./tools/permission-engine.js";

export async function createRuntime(cwd = process.cwd()) {
  const config = await loadRuntimeConfig({ cwd });
  const store = new FileSessionStore(config.sessionDir);
  const client = new OpenAICompatibleClient();
  const tools = createDefaultToolRegistry({ workspaceRoot: config.cwd });
  const permissionEngine = new PermissionEngine({ workspaceRoot: config.cwd });
  const runtime = new ChatRuntime({
    store,
    models: config.models,
    tools,
    permissionEngine,
    loopBudget: config.loopBudget,
    streamChat: (input) => client.streamChat(input)
  });

  return {
    config,
    runtime
  };
}
