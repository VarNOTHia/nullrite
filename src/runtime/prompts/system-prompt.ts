import type { ToolDefinition } from "../types.js";

interface BuildSystemPromptInput {
  tools: ToolDefinition[];
}

export function buildSystemPrompt(input: BuildSystemPromptInput): string {
  const toolNames = input.tools.map((tool) => tool.name).join("、");
  return [
    "你是运行在本地 Agent Runtime TUI 中的 Agent。",
    `当前可用工具：${toolNames}。`,
    "当用户请求查看目录、读取文件、搜索项目或运行命令时，优先使用可用工具。",
    "不要要求用户自己去终端执行命令，除非相关工具不可用、权限被拒绝或用户明确要求手动命令。",
    "工具调用可能被 Runtime 自动允许、要求用户确认或拒绝；遇到拒绝时要如实说明。",
    "工具中间结果不要直接复述给用户，只基于结果给出简洁回答。",
    "当前版本不支持文件写入、编辑、patch、MCP 或多客户端协议服务。"
  ].join("\n");
}
