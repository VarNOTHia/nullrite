# Sprint 5 Verification：验证与交接

## 当前状态

Sprint 5 已完成首版：Runtime stream、session event log 和 TUI 消费逻辑已经切换到稳定 `RuntimeEvent` envelope。

## 已实现文件

- `src/runtime/types.ts`：新增 `RuntimeEvent`、`RuntimeEventType`、`RuntimeEventScope`、`RuntimeEventVisibility` 和 `ToolObservationStatus`。
- `src/runtime/runtime-events.ts`：新增统一创建 Runtime event 的 helper。
- `src/runtime/session-store.ts`：`appendEvent()` 新写入稳定 Runtime event；读取旧 session 时将 Sprint 2-4 的 `tool_call_*` / `permission_decided` 规范化成新事件。
- `src/runtime/chat-runtime.ts`：用户消息写入后发出 `session.message.appended`。
- `src/runtime/loops/agent-loop.ts`：`RuntimeStreamEvent` 收敛为 `RuntimeEvent`。
- `src/runtime/loops/tool-calling-loop.ts`：模型请求、模型消息完成、工具调用请求、权限决策、工具状态、工具审计、tool observation、loop status 和 assistant 文本都通过稳定事件输出。
- `src/tui/App.tsx`：TUI 只消费 `visibility = "user"` 的 `model.text.delta`、`tool.status.changed` 和 `agent.loop.status`。
- `tests/chat-runtime.test.ts`：新增 Runtime event envelope 和 observation 分离测试，并迁移旧事件断言。
- `tests/session-store.test.ts`：新增稳定 event 写入和 legacy event 规范化测试。

## 验证结果

- `/Users/fty/.bun/bin/bun run test tests/chat-runtime.test.ts tests/session-store.test.ts`：通过，2 个测试文件，18 个测试。
- `/Users/fty/.bun/bin/bun run test`：通过，8 个测试文件，52 个测试。
- `/Users/fty/.bun/bin/bun run typecheck`：通过。

## 交接说明

## 当前行为说明

- `sendMessage()` 现在输出稳定 `RuntimeEvent`，所有事件都包含 `id`、`type`、`scope`、`visibility`、`sessionId` 和 `createdAt`。
- assistant 文本使用 `model.text.delta`，TUI 将其作为用户可见流式文本。
- 工具进度使用 `tool.status.changed`，TUI 将其作为用户可见状态。
- loop 停止状态使用 `agent.loop.status`。
- 工具执行结果不直接混用 status 或 audit event，而是生成 `tool.observation.created`，再作为 tool message 回填给模型。
- `tool.call.completed` / `tool.call.failed` 是审计事件；`tool.observation.created` 是模型 observation；`tool.status.changed` 是用户状态。
- session event log 新写入稳定事件；旧 session 中的 `tool_call_requested`、`permission_decided`、`tool_call_started`、`tool_call_finished`、`tool_call_failed` 会在读取时规范化。

## 已知缺口

- 本期不持久化每个 `model.text.delta`，最终 assistant 内容仍通过 `messages` 持久化。
- 本期不实现 HTTP/SSE server，只为后续协议服务稳定事件结构。
- 本期不增加 usage、token、cost、reasoning delta 或 provider failure event。
- 本期不实现 Plan-and-Execute；Plan 模式后续应在该事件 envelope 上增加 `plan.*` 或 `agent.step.*`。
