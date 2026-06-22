# Agent Runtime 项目长期规划

## 项目定位

本项目用于学习和展示 Agent Runtime 的工程化开发。项目目标不是一次性复制成熟 Coding Agent，而是用多个可运行 sprint 逐步拆解 Runtime 的核心能力：对话流式输出、session 持久化、模型配置、命令控制、工具调用、权限审批、执行环境抽象、事件流和未来多客户端协议。

## 架构边界

- Runtime 是核心复用单元，TUI 是客户端。
- TUI 负责展示、输入、命令和用户交互，不拥有模型调用和 session 存储逻辑。
- Runtime 负责模型网关、session 存储、流式事件、后续工具调度和控制面能力。
- 模型接入先采用 OpenAI-compatible Chat Completions streaming。
- 当前 Sprint 1-5 仍从 workspace 目录读取 `models.toml` 和 `.env`；后续通过 Workspace/Config 解耦迁移到全局配置 + 项目覆盖。
- 本项目默认使用 Bun + TypeScript 构建本地 CLI/TUI。

## 长期能力路线

1. Sprint 1：本地对话 TUI
   - 使用 Ink 实现极简对话界面。
   - 使用 `models.toml` 管理模型名称、base URL、API model 和 reasoning effort 支持情况。
   - 使用 `.env` 管理 API key 和 session 存储目录。
   - 支持流式输出、session 保存、`/model` 切换模型和推理强度、`/session` 查看和恢复会话。

2. Sprint 2：Tool Calling 与受控命令执行
   - 已引入 Tool Registry、Permission Engine 和 Tool Calling Runtime。
   - 已实现第一批工具：`list_files`、`read_file`、`search_files` 和 `command_eval`。
   - 已引入最小 system prompt builder，让模型知道自己运行在本地 Runtime 中，并优先使用工具处理目录、文件、搜索和命令需求。
   - 只读工具使用 Node API 实现，减少 fish、zsh、bash 等终端适配成本。
   - `command_eval` 默认需要用户确认，高风险命令默认拒绝。
   - TUI 已展示简短工具 loading 状态，隐藏中间工具输出，只展示最终回答。
   - 本 sprint 不做文件编辑、patch、MCP、协议服务或复杂 prompt profile。

3. Sprint 3：编辑工具与更成熟 prompt 策略
   - 已增加 `write_file`、`edit_file`、`delete_path`。
   - 已实现项目内回收站删除：删除只移动到 `.agent-runtime/trash`。
   - 已增加 session security mode：`strict`、`balanced`、`trusted`。
   - 已增加 `original` 自定义安全模式，支持 `trust` 写入 session 级 `security-policy.json`。
   - 已拦截 `command_eval` 中明显写入、删除、移动和 in-place edit 命令，要求模型使用专用工具。
   - TUI 已展示当前 workspace 目录和 security mode，并支持彩色 diff 审批预览。
   - `apply_patch`、diff review UI 和回收站恢复留到后续 sprint。

4. Sprint 4：Agent Loop 抽象与循环预算
   - 已将隐含在 `ChatRuntime` 中的工具调用循环抽象为 `AgentLoop` interface。
   - 已实现 `ToolCallingLoop`，承接当前 ReAct-style tool-calling loop。
   - 已引入 `AgentLoopBudget` 和 `LoopGuard`，默认 `maxRounds = 40`、`maxToolCalls = 160`。
   - 已支持重复工具调用、连续错误、最大运行时间和模型 idle timeout 检测。
   - 已支持预算耗尽后的 finalize-only 总结轮。

5. Sprint 5：Runtime Event 事件化
   - 已将当前 `assistant_delta`、`tool_status`、`loop_status` 扩展成稳定 Runtime event envelope。
   - 已区分模型事件、Agent Loop 事件、工具事件、权限事件、session 事件和用户可见消息。
   - 已将 tool result 明确建模为 `tool.observation.created`，区分“给模型看的 observation”“给用户看的 status”“给审计看的 event”。
   - 已让 `FileSessionStore` 新写入稳定 Runtime event，并兼容读取 Sprint 2-4 旧 tool event。
   - 为后续 HTTP/SSE 协议服务、Plan 模式和可视化调试面板打基础。

6. Sprint 6：Workspace 与 Config 解耦
   - 让 CLI 可以在任意目录启动，当前启动目录作为 workspace，而不是要求每个 workspace 都复制完整模型配置。
   - 引入全局配置目录，例如 `~/.agent-runtime/config.toml`，用于保存模型、provider、默认 security mode 和默认 session 策略。
   - 支持项目级覆盖配置，例如 `.agent-runtime/config.toml`，只记录该项目的局部差异。
   - 支持本地个人覆盖配置，例如 `.agent-runtime/settings.local.toml`，默认不提交。
   - 支持 `--cwd` 和 `--config`，让 workspace 和配置来源显式可控。
   - 明确 session 默认存储策略：全局按 workspace 分目录保存，或由项目配置覆盖到 workspace 内。
   - 本期不做上下文压缩、Plan 模式、Execution Environment 或 MCP。

7. Sprint 7：Context Budget 与上下文压缩
   - 引入 `ContextBuilder` / `ContextManager`，把模型请求前的 messages 组装从 `ChatRuntime` 中进一步抽离。
   - 增加最小上下文预算：`maxContextMessages`、`maxObservationChars`、`recentMessagesWindow`。
   - 保留 system prompt、最近对话、当前任务关键 tool observation；对较早消息和较长 observation 进行摘要。
   - 将压缩摘要作为可审计 session message 或 Runtime event 持久化。
   - 增加 `context.compaction.started` / `context.compaction.completed` 等 Runtime event。
   - 先做字符/消息数量级预算，token 精算、usage/cost budget 和 provider-specific tokenizer 留到后续。
   - 本期不做 Plan-and-Execute 或多 Agent。

8. Sprint 8：Plan 模式与 Plan-and-Execute
   - 增加 `/plan` 或 Plan Mode，让 Agent 先生成结构化计划而不是立即执行。
   - 引入 `PlanAndExecuteLoop`，作为 `AgentLoop` 的上层实现。
   - 每个 plan step 可复用当前 `ToolCallingLoop` 执行，并记录 step status。
   - 支持用户确认计划、修改计划、逐步执行、暂停和总结。
   - 本期仍不暴露模型 hidden thought，只暴露 plan、action、observation、result 等可审计事件。

9. Sprint 9：Execution Environment 与工具协议收敛
   - 引入 `ExecutionEnvironment`，把文件系统、进程执行、Git、测试运行从 tool 实现中抽离。
   - 增加更完整的语义工具：`glob_files`、`apply_patch`、`git_diff`、`run_tests`、受控 `bash`。
   - 让 Agent 面向稳定工具词汇，不直接依赖 macOS、fish、zsh、bash 或 Bun 细节。
   - 对修改工具补充更成熟的 diff review 和回滚/恢复能力。

10. Sprint 10：MCP Client 集成
   - 先作为 MCP client 接入外部 MCP server，而不是先实现 MCP server。
   - 支持发现 MCP tools，并映射进内部 Tool Registry。
   - 支持 MCP resources 作为只读上下文来源，支持 MCP prompts 作为可选任务模板。
   - MCP tool 调用仍必须经过本项目的 Permission Engine 和 TUI Review。
   - 初期优先支持 stdio transport；远程 Streamable HTTP 留到后续。

11. Sprint 11：Skill 系统
   - 引入项目内 skill 目录，例如 `.agent-runtime/skills/` 或 `skills/`。
   - Skill 先定义为“可审计的任务能力包”：说明、触发条件、prompt 片段、允许工具、可选脚本和验证命令。
   - Runtime 根据用户意图和 skill metadata 选择是否注入 skill prompt/context。
   - Skill 内脚本不直接绕过权限；执行仍走 Tool Registry、ExecutionEnvironment 和 Permission Engine。
   - 支持 `/skill` 查看、启用、禁用和调试当前注入的 skill。

12. 后续：协议服务与多客户端
   - 在 Runtime SDK 之外提供 HTTP/SSE 或 WebSocket 服务。
   - 让 TUI、Web UI 和自动化任务都可以通过公开协议接入。
   - 将 Runtime event 作为协议输出主干，减少 TUI 与 Runtime 的耦合。

## 当前默认取舍

- 先做可运行 demo，再逐步成熟化架构。
- Sprint 1 不做 Agent Loop、工具调用、权限、MCP、HTTP server 和多客户端协议。
- 文档默认中文，代码命名和协议字段使用英文。
- 大功能进入 sprint 管理，小修复更新现有 sprint 文档即可。
