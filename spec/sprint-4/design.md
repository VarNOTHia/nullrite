# Sprint 4 Design：AgentLoop、ToolCallingLoop 与 LoopGuard

## 核心判断

本期不把 Runtime 直接升级成 Plan-and-Execute。更稳的路径是先抽象底层 loop，把现有工具调用循环命名并封装为 `ToolCallingLoop`。

后续 Plan-and-Execute 可以作为更上层 loop：

```txt
PlanAndExecuteLoop
  step 1 -> ToolCallingLoop
  step 2 -> ToolCallingLoop
  step 3 -> ToolCallingLoop
```

因此 Sprint 4 的架构重点是：让 loop 策略可替换，而不是马上引入 planner。

## 架构图

```mermaid
flowchart TD
  tui["TUI\n输入、状态、审批展示"]
  chat["ChatRuntime\nsession + model + conversation"]
  loop["AgentLoop interface\nrun(input) -> RuntimeStreamEvent"]
  toolLoop["ToolCallingLoop\nmodel -> tool -> observation -> model"]
  guard["LoopGuard\nbudget + stall detection"]
  model["OpenAI-compatible Client\nstreamChat"]
  registry["Tool Registry\n工具 schema + execute"]
  permission["Permission Engine\nallow / ask / deny"]
  approval["TUI Approval\nallow / deny / trust"]
  session["Session Store\nmessages + events"]
  future["PlanAndExecuteLoop\n未来上层 planner"]

  tui --> chat
  chat --> loop
  loop --> toolLoop
  future -.-> loop
  toolLoop --> guard
  toolLoop --> model
  model -- content_delta / assistant_message --> toolLoop
  toolLoop -- tool_calls --> registry
  registry --> permission
  permission -- ask --> approval
  approval --> toolLoop
  permission -- allow --> registry
  registry -- tool result observation --> toolLoop
  toolLoop -- assistant_delta / tool_status / loop_status --> chat
  chat --> tui
  toolLoop --> session
  chat --> session
```

这张图强调 Sprint 4 的新边界：`ChatRuntime` 不再拥有具体循环策略；当前默认策略是 `ToolCallingLoop`，未来的 `PlanAndExecuteLoop` 可以作为更上层策略复用同一个 `AgentLoop` 抽象或组合底层 `ToolCallingLoop`。

## 模块边界

- `src/runtime/chat-runtime.ts`
  - 负责 session、模型选择、system prompt conversation 构造。
  - 调用 `AgentLoop.run()`。
  - 不再直接执行工具调用循环。
- `src/runtime/loops/agent-loop.ts`
  - 定义 `AgentLoop`、`AgentLoopBudget`、`RuntimeStreamEvent`、审批请求类型和 stop reason。
- `src/runtime/loops/tool-calling-loop.ts`
  - 实现当前 ReAct-style tool-calling loop。
  - 负责模型轮次、工具执行、权限审批、工具结果回填、最终回复持久化。
- `src/runtime/loops/loop-guard.ts`
  - 负责预算判断和停滞检测。

## Loop Budget

默认预算参考 Coding Agent 的常见工作量，而不是 demo：

| 字段 | 默认值 | 用途 |
| --- | --- | --- |
| `maxRounds` | 40 | 最多模型轮次。 |
| `maxToolCalls` | 160 | 最多工具调用次数。 |
| `maxDurationMs` | 600000 | 单次用户消息最多运行 10 分钟。 |
| `modelIdleTimeoutMs` | 120000 | 模型流 120 秒无事件则停止。 |
| `maxConsecutiveRepeatedToolCalls` | 3 | 连续同工具同参数重复 3 次停止。 |
| `maxConsecutiveToolErrors` | 3 | 连续工具失败或拒绝 3 次停止。 |
| `maxNoProgressRounds` | 6 | 连续无进展轮次上限。 |

## Stop 策略

- 普通预算耗尽：进入 finalize-only，总结已做事项和停止原因。
- 危险停滞：直接抛出 `AgentLoopStoppedError`。
- finalize-only 阶段不传 tools；如果模型仍请求工具，Runtime 强制停止。

## 配置

`.env` 支持：

- `AGENT_MAX_ROUNDS`
- `AGENT_MAX_TOOL_CALLS`
- `AGENT_MAX_DURATION_MS`
- `AGENT_MODEL_IDLE_TIMEOUT_MS`
- `AGENT_MAX_REPEATED_TOOL_CALLS`
- `AGENT_MAX_TOOL_ERRORS`
- `AGENT_MAX_NO_PROGRESS_ROUNDS`

## 后续延展

- 把 provider output 进一步标准化成 `model.*` runtime events。
- 增加 `PlanAndExecuteLoop`。
- 增加 cost budget、token budget 和 context compaction。
- 增加 checkpoint/resume，让长任务可恢复。
