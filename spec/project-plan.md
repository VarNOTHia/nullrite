# Agent Runtime 项目长期规划

## 项目定位

本项目用于学习和展示 Agent Runtime 的工程化开发。项目目标不是一次性复制成熟 Coding Agent，而是用多个可运行 sprint 逐步拆解 Runtime 的核心能力：对话流式输出、session 持久化、模型配置、命令控制、工具调用、权限审批、执行环境抽象、事件流和未来多客户端协议。

## 架构边界

- Runtime 是核心复用单元，TUI 是客户端。
- TUI 负责展示、输入、命令和用户交互，不拥有模型调用和 session 存储逻辑。
- Runtime 负责模型网关、session 存储、流式事件、后续工具调度和控制面能力。
- 模型接入先采用 OpenAI-compatible Chat Completions streaming。
- 项目配置优先放在项目目录：模型配置在 `models.toml`，敏感 key 和 session 目录在 `.env`。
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

5. 后续：Runtime 事件化
   - 将模型流式输出抽象成稳定 Runtime event。
   - 区分 message、delta、error、session update、loop status 等事件类型。

6. 后续：工具调用与执行环境
   - 增加更完整的 grep、glob、bash 等语义工具。
   - 引入 Execution Environment，避免 Agent Loop 直接依赖 OS API。

7. 后续：权限与审批
   - 对写文件、执行命令和外部目录访问建立 allow、ask、deny 规则。
   - TUI 只呈现审批请求，Runtime 保留最终权限判断。

8. 后续：协议服务
   - 在 Runtime SDK 之外提供 HTTP/SSE 或 WebSocket 服务。
   - 让 TUI、Web UI 和自动化任务都可以通过公开协议接入。

## 当前默认取舍

- 先做可运行 demo，再逐步成熟化架构。
- Sprint 1 不做 Agent Loop、工具调用、权限、MCP、HTTP server 和多客户端协议。
- 文档默认中文，代码命名和协议字段使用英文。
- 大功能进入 sprint 管理，小修复更新现有 sprint 文档即可。
