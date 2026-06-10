# Sprint 4 Verification：验证与交接

## 当前状态

Sprint 4 已完成首版：`AgentLoop` interface、`ToolCallingLoop`、`LoopGuard`、可配置 `AgentLoopBudget` 和 TUI `loop_status` 展示已经落地。

## 已实现文件

- `src/runtime/loops/agent-loop.ts`：定义 `AgentLoop`、`RuntimeStreamEvent`、审批类型、预算默认值和停止错误。
- `src/runtime/loops/tool-calling-loop.ts`：实现当前 tool-calling loop，并从 `ChatRuntime` 迁移工具执行、权限审批、工具结果回填和 finalize-only。
- `src/runtime/loops/loop-guard.ts`：实现 round/tool/duration/repeated/error/no-progress guard。
- `src/runtime/chat-runtime.ts`：精简为 session、模型和 conversation 编排，并委托 `AgentLoop.run()`。
- `src/runtime/types.ts`：新增 `AgentLoopBudget` 和 `RuntimeConfig.loopBudget`。
- `src/runtime/config.ts`：读取 `.env` 中的 loop budget 覆盖项。
- `src/runtime/bootstrap.ts`：将 `config.loopBudget` 注入 `ChatRuntime`。
- `src/tui/App.tsx`：展示 `loop_status`。
- `.env.example`：记录 loop budget 配置项。
- `tests/chat-runtime.test.ts`：新增超过 5 轮、重复调用截停、finalize-only 测试。
- `tests/models.test.ts`：新增 loop budget 默认值和 env 覆盖测试。

## 验证结果

- `/Users/fty/.bun/bin/bun run test tests/chat-runtime.test.ts`：通过，10 个测试。
- `/Users/fty/.bun/bin/bun run test tests/models.test.ts`：通过，4 个测试。
- `/Users/fty/.bun/bin/bun run test`：通过，8 个测试文件，46 个测试。
- `/Users/fty/.bun/bin/bun run typecheck`：通过。
- `SESSION_DIR=.tmp/tui-sprint4-smoke SECURITY_MODE=strict /Users/fty/.bun/bin/bun run src/index.tsx`：TUI 可以启动并完成 Runtime 初始化；底栏显示 `deepseek-chat | security: strict | cwd: agent-runtime`；随后已中断并清理临时 session。

## 当前行为说明

- 默认 `maxRounds = 40`，替代 Sprint 2/3 的 5 轮 demo 限制。
- 一轮模型响应内可以包含多个 tool calls，round 和 tool call 分开计数。
- 达到 `maxRounds`、`maxToolCalls` 或 `maxDurationMs` 时，Runtime 发出 `loop_status`，然后进入 finalize-only。
- finalize-only 不再传 tools，避免模型继续调用工具。
- 连续同工具同参数达到 `maxConsecutiveRepeatedToolCalls` 时，Runtime 抛出 `AgentLoopStoppedError`。
- 连续工具失败或拒绝达到 `maxConsecutiveToolErrors` 时，Runtime 抛出 `AgentLoopStoppedError`。
- `modelIdleTimeoutMs` 用于防止模型流长时间没有任何事件。

## 已知缺口

- `noProgress` 当前是轻量实现，主要依赖工具成功/失败状态，尚未比较文件 diff、上下文新增信息或 plan step 状态。
- 尚未实现 cost budget、token budget 和 context compaction。
- 尚未实现 Plan-and-Execute；当前只是为它预留 interface。
- finalize-only 依赖模型遵守“不再调用工具”的系统消息；如果仍请求工具，Runtime 会强制停止。
