import { describe, expect, test } from "vitest";
import { buildSystemPrompt } from "../src/runtime/prompts/system-prompt.js";
import { createDefaultToolRegistry } from "../src/runtime/tools/default-tools.js";

describe("buildSystemPrompt", () => {
  test("describes local runtime identity, available tools, and current limits", () => {
    const registry = createDefaultToolRegistry({ workspaceRoot: process.cwd() });

    const prompt = buildSystemPrompt({ tools: registry.list() });

    expect(prompt).toContain("本地 Agent Runtime TUI");
    expect(prompt).toContain("list_files");
    expect(prompt).toContain("read_file");
    expect(prompt).toContain("search_files");
    expect(prompt).toContain("write_file");
    expect(prompt).toContain("edit_file");
    expect(prompt).toContain("delete_path");
    expect(prompt).toContain("command_eval");
    expect(prompt).toContain("优先使用可用工具");
    expect(prompt).toContain("必须使用 write_file、edit_file 或 delete_path");
    expect(prompt).toContain("不要要求用户自己去终端执行命令");
    expect(prompt).toContain("删除工具只会把目标移入项目回收站");
    expect(prompt).toContain("不支持 patch、MCP");
  });
});
