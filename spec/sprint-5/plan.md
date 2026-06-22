# Sprint 5 Plan：Runtime Event 事件化

## 本期范围

- 定义 `RuntimeEvent`、`RuntimeEventType`、`RuntimeEventScope` 和 `RuntimeEventVisibility`。
- 增加 Runtime event 创建 helper，保证事件统一带 `id`、`createdAt` 和 `sessionId`。
- 将 `RuntimeStreamEvent` 改成稳定 `RuntimeEvent`。
- 更新 `ChatRuntime`，在 user/assistant message append 时生成 `session.message.appended`。
- 更新 `ToolCallingLoop`，把模型、工具、权限和 loop 状态转换成稳定事件。
- 更新 `FileSessionStore`，新写入稳定事件，读取旧事件时做兼容规范化。
- 更新 TUI，只消费 `visibility = "user"` 的文本和状态事件。
- 更新测试和 sprint 交接文档。

## 明确不做

- 不做 HTTP/SSE server。
- 不做 Plan-and-Execute。
- 不做 usage/cost/token event。
- 不持久化每个 `model.text.delta`。
- 不改模型 provider SDK。

## 交付顺序

1. 写失败测试：稳定 envelope、工具 observation 分离、legacy session event 规范化。
2. 定义 Runtime event 类型和 helper。
3. 更新 session store 的 append/normalize 行为。
4. 更新 ChatRuntime 的 session message event。
5. 更新 ToolCallingLoop 的模型、工具、权限和 loop event。
6. 更新 TUI 对新事件的消费逻辑。
7. 批量更新旧断言。
8. 运行测试和类型检查。
9. 更新 `verification.md`。
