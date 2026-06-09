# Sprint 1 Requirement：本地对话 TUI 初始化

## 背景

Agent Runtime 项目需要先从一个可运行的本地对话 TUI 开始。Sprint 1 的目标不是实现完整 Agent Loop，而是跑通 Runtime 最基础的链路：读取模型配置、创建或恢复 session、向 OpenAI-compatible Chat Completions 接口发起流式请求，并在 Ink TUI 中展示回复。

## 功能需求

- 使用 Bun + TypeScript 创建本地 TUI 程序。
- TUI 使用 Ink 实现一个简单对话框体验。
- 程序分为 Runtime/Agent 层和 TUI 层。
- Runtime 层从项目目录的 `models.toml` 读取模型配置。
- `.env` 管理 session 存储目录和模型 API key。
- 如果 `.env` 没有配置 `SESSION_DIR`，session 默认存储在当前项目目录的 `.agent-runtime/sessions`。
- session 以 UUID 为 key，每个 session 使用独立目录保存 `session.json`。
- `session.json` 保存 session 元信息、当前模型、推理强度和消息内容。
- 模型请求使用 OpenAI-compatible Chat Completions streaming。
- 支持流式显示 assistant 回复。
- 支持 `/model` 命令查看和切换模型。
- 支持 `/model <name> <reasoning_effort>` 切换模型和推理强度。
- 支持 `/session` 命令查看已有 session。
- 支持 `/session <id>` 恢复已有 session。
- 支持 `/session new` 创建新 session。

## 不做范围

- 不实现 Agent Loop。
- 不实现工具调用、函数调用、MCP、权限审批和执行环境抽象。
- 不实现 HTTP server、SSE server、WebSocket server 或外部协议服务。
- 不实现多客户端同步。
- 不实现复杂终端布局、主题系统、历史搜索和富文本 markdown 渲染。
- 不把 API key 写入 `models.toml` 或提交到仓库。

## 成功标准

- 程序可以读取 `models.toml` 并识别默认模型。
- 程序可以在缺少 `SESSION_DIR` 时使用 `.agent-runtime/sessions`。
- 新 session 会创建独立目录和 `session.json`。
- 用户消息和 assistant 回复会写入同一个 session。
- OpenAI-compatible stream chunk 可以被解析为增量文本。
- `/model` 可以展示模型切换提示，`/model <name> <effort>` 可以更新当前 session 的模型设置。
- `/session` 可以展示 session 列表，`/session <id>` 可以恢复历史消息。
- 测试和类型检查通过。

## 待确认项

- `/model` 后续是否升级为方向键选择器。
- `/session` 后续是否支持删除、重命名和搜索。
- reasoning effort 是否需要兼容更多 provider 自定义字段。
- 是否需要在 Sprint 2 把模型输出抽象为 Runtime event log。
