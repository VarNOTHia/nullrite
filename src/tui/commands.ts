import type { ReasoningEffort, RuntimeConfig, SecurityMode, SessionSummary } from "../runtime/types.js";

export type SlashCommandResult =
  | { type: "none" }
  | { type: "info"; message: string }
  | { type: "set-model"; modelName: string; reasoningEffort?: ReasoningEffort; message: string }
  | { type: "set-security"; securityMode: SecurityMode; message: string }
  | { type: "edit-security"; message: string }
  | { type: "restore-session"; sessionId: string; message: string }
  | { type: "new-session"; message: string }
  | { type: "exit"; message: string }
  | { type: "error"; message: string };

interface ApplySlashCommandInput {
  input: string;
  config: RuntimeConfig;
  sessions: SessionSummary[];
}

export function applySlashCommand(input: ApplySlashCommandInput): SlashCommandResult {
  const trimmed = input.input.trim();
  if (!trimmed.startsWith("/")) {
    return { type: "none" };
  }

  const [command, ...args] = trimmed.split(/\s+/);
  switch (command) {
    case "/help":
      return { type: "info", message: helpMessage() };
    case "/exit":
    case "/quit":
      return { type: "exit", message: "已退出。" };
    case "/model":
      return handleModelCommand(args, input.config);
    case "/session":
      return handleSessionCommand(args, input.sessions);
    case "/security":
      return handleSecurityCommand(args);
    default:
      return { type: "error", message: `未知命令：${command}。输入 /help 查看可用命令。` };
  }
}

function handleSecurityCommand(args: string[]): SlashCommandResult {
  if (args.length === 0) {
    return {
      type: "info",
      message: [
        "可用安全等级：",
        "- strict：所有修改都需要批准",
        "- balanced：写入/编辑可自动执行，命令和删除需要审批",
        "- trusted：普通修改可自动执行，最高风险目标仍需 review",
        "- original：使用当前 session 的自定义信任规则",
        "",
        "用法：/security <strict|balanced|trusted|original> 或 /security edit"
      ].join("\n")
    };
  }

  if (args[0] === "edit") {
    return {
      type: "edit-security",
      message: "正在打开当前 session 的自定义安全配置。"
    };
  }

  const mode = args[0] as SecurityMode | undefined;
  if (!mode || !["strict", "balanced", "trusted", "original"].includes(mode)) {
    return { type: "error", message: "未知安全等级。可选：strict, balanced, trusted, original" };
  }
  return {
    type: "set-security",
    securityMode: mode,
    message: `已切换安全等级：${mode}`
  };
}

function handleModelCommand(args: string[], config: RuntimeConfig): SlashCommandResult {
  if (args.length === 0) {
    return { type: "info", message: modelListMessage(config) };
  }

  const [modelName, effort] = args;
  if (!modelName) {
    return { type: "error", message: "模型名称不能为空。" };
  }
  const model = config.models[modelName];
  if (!model) {
    return { type: "error", message: `未知模型：${modelName}。输入 /model 查看可用模型。` };
  }

  if (!model.supportsReasoningEffort) {
    if (effort) {
      return { type: "error", message: `模型 ${modelName} 不支持 reasoning_effort。` };
    }
    return {
      type: "set-model",
      modelName,
      reasoningEffort: undefined,
      message: `已切换模型：${modelName}`
    };
  }

  const selectedEffort = (effort ?? model.defaultReasoningEffort) as ReasoningEffort | undefined;
  if (!selectedEffort) {
    return { type: "error", message: `模型 ${modelName} 需要指定 reasoning_effort。` };
  }
  if (!model.reasoningEfforts?.includes(selectedEffort)) {
    return {
      type: "error",
      message: `模型 ${modelName} 不支持 reasoning_effort=${selectedEffort}。可选：${model.reasoningEfforts?.join(", ")}`
    };
  }

  return {
    type: "set-model",
    modelName,
    reasoningEffort: selectedEffort,
    message: `已切换模型：${modelName}，reasoning_effort=${selectedEffort}`
  };
}

function handleSessionCommand(args: string[], sessions: SessionSummary[]): SlashCommandResult {
  if (args.length === 0) {
    return { type: "info", message: sessionListMessage(sessions) };
  }

  const [sessionId] = args;
  if (sessionId === "new") {
    return { type: "new-session", message: "已创建新 session。" };
  }
  if (!sessionId) {
    return { type: "error", message: "session id 不能为空。" };
  }
  const session = sessions.find((item) => item.id === sessionId);
  if (!session) {
    return { type: "error", message: `未找到 session：${sessionId}` };
  }
  return {
    type: "restore-session",
    sessionId,
    message: `已切换到 session：${sessionId}`
  };
}

function modelListMessage(config: RuntimeConfig): string {
  const rows = Object.values(config.models)
    .map((model) => {
      const effort = model.supportsReasoningEffort
        ? ` reasoning_effort: ${model.reasoningEfforts?.join(", ")}`
        : " reasoning_effort: unsupported";
      return `- ${model.name} (${model.displayName})${effort}`;
    })
    .join("\n");
  return [`可用模型：`, rows, "", "用法：/model <name> [reasoning_effort]"].join("\n");
}

function sessionListMessage(sessions: SessionSummary[]): string {
  if (sessions.length === 0) {
    return "暂无 session。用法：/session new";
  }
  const rows = sessions
    .map((session) => `- ${session.id} ${session.title} (${session.messageCount} messages, ${session.modelName})`)
    .join("\n");
  return [`可恢复 session：`, rows, "", "用法：/session <id> 或 /session new"].join("\n");
}

function helpMessage(): string {
  return [
    "可用命令：",
    "- /model：查看模型",
    "- /model <name> [reasoning_effort]：切换模型",
    "- /session：查看 session",
    "- /session <id>：恢复 session",
    "- /session new：创建新 session",
    "- /security：查看安全等级",
    "- /security <strict|balanced|trusted|original>：切换当前 session 安全等级",
    "- /security edit：查看当前 session 自定义安全配置文件",
    "- /exit：退出"
  ].join("\n");
}
