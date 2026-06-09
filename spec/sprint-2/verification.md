# Sprint 2 Verification：验证与交接

## 历史验证记录

- 2026-06-09：完成 Sprint 2 代码实现，测试和类型检查通过。
- 2026-06-09：根据代码评审修复 symlink workspace 外逃、shell executable 绕过、缺 Permission Engine fail-open、无 index streamed tool-call 拼接问题。

## 当前交接状态

- Sprint 2 已实现：tool calling、只读工具、受控命令执行、权限判断、TUI 过程提示和最小 system prompt builder。
- Sprint 2 不做文件编辑、写入、patch、MCP 或协议服务。
- 工具执行中间结果默认隐藏，只给模型和 session event 使用。
- 用户可见层只展示短 loading 文案、必要审批提示和最终 assistant 回复。
- 每个工具通过注册元数据配置 `progressText`，例如 `listing_files...`。
- 审批交互先做简单键盘选择：允许本次 / 拒绝。
- Sprint 2 不做 `always allow`。
- `command_eval` 不开放 shell 模式。
- 复杂 prompt profile、更多操作和写文件行为约束放到 Sprint 3。

## 已实现文件

- `src/runtime/types.ts`：补充 tool call、model message、model stream event、permission decision、session event 等类型。
- `src/runtime/prompts/system-prompt.ts`：最小 system prompt builder。
- `src/runtime/tools/tool-registry.ts`：Tool Registry。
- `src/runtime/tools/permission-engine.ts`：Permission Engine。
- `src/runtime/tools/default-tools.ts`：`list_files`、`read_file`、`search_files`、`command_eval`。
- `src/runtime/tools/workspace-paths.ts`：workspace 路径与敏感文件规则。
- `src/runtime/openai-compatible-client.ts`：发送 `tools`，解析 streamed `tool_calls`。
- `src/runtime/chat-runtime.ts`：tool-call loop、审批回调、工具状态事件、session event 记录。
- `src/runtime/session-store.ts`：session event 持久化。
- `src/runtime/bootstrap.ts`：默认工具注册和权限引擎装配。
- `src/tui/App.tsx`：工具 loading 文案和 y/n 审批 UI。

## 已补充测试

- `tests/system-prompt.test.ts`：system prompt 身份、工具和能力边界。
- `tests/tools.test.ts`：默认工具注册、文件工具执行、权限分级。
- `tests/openai-compatible-client.test.ts`：tool schema 发送和 streamed tool call 拼接。
- `tests/chat-runtime.test.ts`：允许的 tool loop、ask/deny 审批分支、session event 记录。

## 下一位 Agent 接手建议

- 如果继续 Sprint 3，优先加写入/编辑工具前的测试和权限规则，不要直接从 `command_eval` 扩大能力。
- 文件读取、列目录、搜索已经优先用 Node API 实现，不要退回 shell 命令兜底。
- `command_eval` 必须默认 `ask`，且结构化参数优先于任意 shell 字符串。
- 敏感文件和 workspace 外路径已经保守处理；扩展规则时先补测试。
- TUI 过程提示保持短句，不展示大段中间输出。
- 当前最终回答流式输出会在模型该轮确认没有 tool call 后再展示，以避免中间推理/工具轮内容泄露给用户。后续如果要更实时，需要引入更细的 Runtime event protocol。

## 本次验证结果

- `/Users/fty/.bun/bin/bun run test`：通过，8 个测试文件，26 个测试。
- `/Users/fty/.bun/bin/bun run typecheck`：通过。
- `rg -n "Hermes|hermes|TODO|TBD" src tests AGENT.md package.json || true`：无输出。
- `SESSION_DIR=.tmp/tui-sprint2-smoke bun run src/index.tsx`：TUI 可以启动并完成 Runtime 初始化，状态行显示 `deepseek-chat` 和 session id；随后已中断并清理临时 session。

## 已知缺口

- 未做真实模型 API tool-call smoke；当前验证覆盖在单元测试和 Runtime stub 流程。
- TUI y/n 审批已接入，但没有做自动化 PTY 按键测试。
- TUI 审批只展示截断后的参数预览，复杂命令的完整参数审计目前依赖 session event，不够适合人工确认。
- `command_eval` 的 allow 白名单很小，只包含 `pwd`、`git status --short`、`git diff --stat`。
- `command_eval` 已阻止 `sh`、`bash`、`zsh`、`fish`、`pwsh`、`powershell`、`cmd`、`env` 这类 shell/launcher 作为直接命令；后续若开放 shell 模式，需要独立设计更强审批。
- `search_files` 是简单 literal search，不是 ripgrep 级别的搜索引擎。
- session event 记录了关键审计信息，但还没有统一 event stream 或可视化审计面板。
