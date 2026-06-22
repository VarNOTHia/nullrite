# Sprint 5 Design：稳定 Runtime Event

## 核心判断

本期不先做 HTTP/SSE server，而是先稳定 Runtime 内部事件协议。也就是说，TUI 仍然直接调用 `ChatRuntime.sendMessage()`，但收到的不再是临时 UI event，而是未来可以直接映射到 SSE / WebSocket / SDK 的 `RuntimeEvent`。

## Event Envelope

所有 Runtime event 使用同一层外壳：

```ts
interface RuntimeEvent {
  id: string;
  type: RuntimeEventType;
  scope: RuntimeEventScope;
  visibility: RuntimeEventVisibility;
  sessionId: string;
  createdAt: string;
}
```

`scope` 表示事件属于哪个 Runtime 子系统：

- `session`
- `model`
- `agent`
- `tool`
- `permission`

`visibility` 表示事件主要面向谁：

- `user`：TUI、Web UI、CLI status 可直接展示。
- `model`：作为 observation 回填给模型，不直接展示给用户。
- `audit`：用于 session 回放、调试、协议订阅和后续可视化面板。

## 事件类型

本期先落地最小稳定集合：

- `session.message.appended`
- `model.request.started`
- `model.message.completed`
- `model.text.delta`
- `model.tool_call.requested`
- `permission.decision.made`
- `tool.status.changed`
- `tool.call.started`
- `tool.call.completed`
- `tool.call.failed`
- `tool.observation.created`
- `agent.loop.status`

## 数据流

```txt
TUI input
  -> ChatRuntime append user message
  -> session.message.appended
  -> ToolCallingLoop
      -> model.request.started
      -> provider stream
      -> model.message.completed
      -> model.tool_call.requested
      -> permission.decision.made
      -> tool.status.changed
      -> tool.call.started
      -> tool.call.completed / tool.call.failed
      -> tool.observation.created
      -> next model round
      -> model.text.delta
      -> session.message.appended
```

`tool.status.changed` 是用户可见状态；`tool.call.completed` 是审计事件；`tool.observation.created` 是回填给模型的 observation。

## 兼容策略

已有 session 文件可能保存旧事件类型：

- `tool_call_requested`
- `permission_decided`
- `tool_call_started`
- `tool_call_finished`
- `tool_call_failed`

`FileSessionStore.getSession()` 读取时将它们规范化为新的 `RuntimeEvent`，避免旧 session 让 TUI 或测试崩溃。新写入只使用 Sprint 5 的稳定事件类型。

## 后续延展

- HTTP/SSE server 可以直接按 `RuntimeEvent` 输出。
- Plan 模式可以增加 `plan.*` 和 `agent.step.*` 事件。
- Execution Environment 可以增加 `environment.command.*`、`artifact.*`、`git.*` 事件。
- 模型层未来可以补充 `model.usage.reported`、`model.request.failed`、`model.reasoning.delta`。
