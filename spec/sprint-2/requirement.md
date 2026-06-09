# Sprint 2 Requirement：Tool Calling 与受控命令执行

## 背景

Sprint 1 已经完成本地对话 TUI、模型配置、流式输出和 session 存储。Sprint 2 开始引入 Agent Runtime 的第一批工具调用能力，让模型可以通过工具理解项目，并在用户确认后运行必要命令。

本 sprint 的目标不是实现完整 Coding Agent，也不实现文件写入。重点是跑通：模型提出 tool call、Runtime 做权限判断、TUI 展示工具执行过程、用户审批高风险动作、Runtime 执行工具并把结果反馈给模型，最后只把最终回复展示给用户。

## 功能需求

- 引入 Tool Registry，用于注册工具名称、schema、handler、默认安全等级和 TUI 展示文案。
- 引入 Permission Engine，用于根据 tool 名称、参数、路径、命令和规则判断 `allow`、`ask`、`deny`。
- 引入 Tool Calling Runtime，用于处理模型返回的 tool call。
- 引入基础 system prompt 组装，让模型知道自己运行在本地 Agent Runtime 中，以及当前有哪些工具、哪些能力尚未实现。
- 第一批工具包括：
  - `list_files`：列出 workspace 内目录或匹配文件。
  - `read_file`：读取 workspace 内普通文件，支持行范围。
  - `search_files`：在 workspace 内搜索文件内容，限制结果数量。
  - `command_eval`：兜底运行命令，默认需要用户确认。
- `list_files`、`read_file`、`search_files` 优先使用 Bun/Node API 实现，不依赖 shell 脚本。
- `command_eval` 使用结构化参数，不直接接收任意 shell 字符串作为唯一输入。
- TUI 在工具调用期间显示短 loading 状态，例如 `listing_files...`、`reading_file...`、`running_command...`。
- 工具执行中的原始 stdout、stderr、搜索结果等中间输出默认不直接展示给用户。
- 模型可以看到工具结果，用于继续推理和生成最终回答。
- 用户只看到最终回答，以及必要的工具状态摘要和审批提示。
- 每个工具可以配置一个简短展示文案，宜简不宜繁。
- 当权限判断为 `ask` 时，TUI 展示工具名、简短原因、关键参数和允许/拒绝选项。
- 当用户请求查看目录、读取文件、搜索项目或运行命令时，system prompt 应要求模型优先使用可用工具，而不是输出通用命令教程。

## 不做范围

- 不实现文件写入、编辑、patch 或 apply_patch。
- 不实现 MCP。
- 不实现 HTTP/SSE server。
- 不实现多客户端同步。
- 不实现复杂权限配置 UI。
- 不实现持久化全局权限配置，只做当前 session 内的临时规则和审批记录。
- 不把 `command_eval` 作为常规读文件、列文件、搜索文件的主路径。
- 不实现复杂 prompt profile、角色模板市场、多模型 prompt 适配或自动 prompt 优化。

## 成功标准

- Agent 可以通过 `list_files` 理解项目目录。
- Agent 可以通过 `read_file` 读取普通代码文件。
- Agent 可以通过 `search_files` 搜索项目内容。
- 读取 `.env`、密钥文件或 workspace 外路径时不会自动执行。
- 运行普通命令默认触发用户确认。
- 明确安全的只读命令可以通过白名单自动执行。
- 高风险命令会被拒绝或强制确认。
- TUI 工具调用期间显示短 loading 文案。
- TUI 默认隐藏中间工具输出，只展示最终回答。
- session 记录 tool call、permission decision 和 tool result 的关键事件。
- system prompt 能正确描述当前 Runtime 能力边界，并引导模型优先使用工具。
- 测试、类型检查和至少一个工具调用 smoke 流程通过。

## 已确认取舍

- 审批交互先做简单键盘选择：允许本次 / 拒绝。
- Sprint 2 不实现 “always allow”。
- Sprint 2 不开放 `command_eval.shell=true`；需要 shell 的复杂命令留到后续单独设计。
- Sprint 2 只做最小 system prompt builder；更复杂的 prompt 版本管理、任务类型路由和写文件行为约束放到后续 sprint。
