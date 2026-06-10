# Sprint 4 Requirement：抽象 Agent Loop 与循环预算

## 背景

Sprint 2/3 已经让模型可以调用工具、经过权限判断并把工具结果回填给模型。但这段 Agent Loop 仍隐含在 `ChatRuntime.sendMessage` 里，且 `maxToolRounds = 5` 更像 demo 保护，不足以支撑正常 Coding Agent 的多轮探索、编辑和验证。

Sprint 4 的目标是把“工具调用循环”提升为显式 Runtime 架构单元：`ChatRuntime` 只负责编排 session、模型和对话上下文；具体循环策略由 `AgentLoop` 实现。当前先实现 `ToolCallingLoop`，为后续 `PlanAndExecuteLoop` 留接口。

## 功能需求

- 定义 `AgentLoop` interface，统一 `run()` 输入和流式事件输出。
- 把当前 model -> tool call -> tool result -> model 的循环迁移到 `ToolCallingLoop`。
- 引入 `AgentLoopBudget`，默认不再使用 5 轮限制：
  - `maxRounds = 40`
  - `maxToolCalls = 160`
  - `maxDurationMs = 600000`
  - `modelIdleTimeoutMs = 120000`
  - `maxConsecutiveRepeatedToolCalls = 3`
  - `maxConsecutiveToolErrors = 3`
  - `maxNoProgressRounds = 6`
- 支持通过 `.env` 覆盖 loop budget。
- 引入 `LoopGuard`，判断硬预算、重复工具调用、连续错误和 idle timeout。
- 达到普通预算时，进入一次 finalize-only 总结轮：不再给模型传 tools，只要求总结已完成内容和停止原因。
- 触发危险停滞时直接停止，例如连续同工具同参数重复调用。
- TUI 能展示 loop budget/finalize 状态。

## 不做范围

- 不实现完整 Plan-and-Execute。
- 不暴露模型 hidden thought。
- 不实现上下文压缩、checkpoint resume 或成本统计。
- 不做多 Agent 调度。
- 不引入 provider SDK；仍沿用现有 OpenAI-compatible client。

## 成功标准

- 正常工具调用可以超过旧的 5 轮限制。
- 重复同工具同参数调用会被 `LoopGuard` 截停。
- `maxRounds` 达到后会触发 finalize-only，不再向模型传 tools。
- `ChatRuntime` 不再直接拥有工具调用循环细节。
- `.env.example` 记录 loop budget 配置项。
- 测试和类型检查通过，sprint 交接文档完整。
