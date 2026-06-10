# Sprint 4 Plan：抽象 Agent Loop 与循环保护

## 本期范围

- 增加 `AgentLoop` interface。
- 增加 `ToolCallingLoop`，承接现有工具调用循环。
- 增加 `LoopGuard` 和 `AgentLoopBudget`。
- 将默认轮次从 5 提升到 40，并增加 tool call、时间、idle、重复调用和连续错误预算。
- `ChatRuntime` 只调用 loop，不直接管理工具调用循环。
- `.env.example` 增加 loop budget 配置。
- TUI 展示 `loop_status`。
- 补充 sprint 文档和测试。

## 明确不做

- 不做 Plan-and-Execute。
- 不做上下文压缩。
- 不做成本统计。
- 不做 checkpoint/resume。
- 不做多 Agent。

## 交付顺序

1. 写失败测试：超过旧 5 轮、重复工具调用截停、达到 round budget 后 finalize-only。
2. 新增 `loops/agent-loop.ts`。
3. 新增 `loops/loop-guard.ts`。
4. 新增 `loops/tool-calling-loop.ts` 并迁移原工具执行逻辑。
5. 精简 `ChatRuntime`，让它委托 `AgentLoop`。
6. 将 loop budget 接入 config/bootstrap。
7. TUI 增加 `loop_status` 展示。
8. 更新文档并运行验证。
