# Sprint 5 Requirement：Runtime Event 事件化

## 背景

Sprint 4 已经把工具调用循环抽象为 `AgentLoop`，但 Runtime 对外仍只暴露临时的 `assistant_delta`、`tool_status`、`loop_status` 三类 stream event；session 内部又单独保存 `tool_call_requested`、`permission_decided` 等审计事件。

这会让后续 HTTP/SSE、Plan 模式、可视化调试面板和多客户端接入缺少统一协议。Sprint 5 的目标是把 Runtime 输出收束成稳定 event envelope，并明确区分：

- 给用户看的状态和文本。
- 给模型看的 tool observation。
- 给审计和 session 回放看的 Runtime event。

## 功能需求

- 定义稳定 `RuntimeEvent` envelope：
  - `id`
  - `type`
  - `scope`
  - `visibility`
  - `sessionId`
  - `createdAt`
- 将 `RuntimeStreamEvent` 改为稳定 Runtime event，而不是临时 UI event。
- 将模型请求、模型消息完成、文本 delta、工具调用请求、权限决策、工具状态、工具完成/失败、tool observation、loop status 和 session message append 建模成明确事件。
- `ToolCallingLoop` 将 provider 输出转换为内部 Runtime event。
- `tool result` 明确以 `tool.observation.created` 事件表达，并与 `tool.status.changed`、`tool.call.completed` 分离。
- `FileSessionStore.events` 保存稳定 Runtime events，并能兼容读取旧 session 里的 Sprint 2-4 tool event。
- TUI 只消费 `visibility = "user"` 的事件来更新流式文本和状态。

## 不做范围

- 不实现 HTTP/SSE server。
- 不实现 Web UI 或可视化调试面板。
- 不实现 Plan-and-Execute。
- 不实现 token/cost usage event。
- 不把每一个文本 delta 持久化到 session events。
- 不暴露模型 hidden thought。

## 成功标准

- `sendMessage()` 输出稳定 `RuntimeEvent`，包含 `id/type/scope/visibility/sessionId/createdAt`。
- assistant 文本使用 `model.text.delta` 事件输出。
- 工具进度使用 `tool.status.changed` 事件输出。
- loop 停止状态使用 `agent.loop.status` 事件输出。
- 工具执行结果会生成 `tool.observation.created`，并作为 observation 回填给模型。
- session events 中不再新增旧的 `tool_call_*` / `permission_decided` 类型。
- 现有 TUI、测试和类型检查通过。
