# Sprint 4 Learnings：轮次限制不是一个数字

## 关键收获

Coding Agent 的 loop 上限不能只用一个很小的 `maxRounds` 解决。5 轮适合 demo，但不适合真实开发任务。正常的开发流可能需要多次读取、搜索、编辑、运行测试和修复。

更合理的做法是把限制拆成预算和 guard：

- `round` 限制模型轮次。
- `toolCall` 限制实际工具执行次数。
- `duration` 限制墙钟时间。
- `idle timeout` 限制模型或工具长时间无事件。
- repeated/error/no-progress guard 判断是否卡住。

## 架构收获

`ChatRuntime` 不应该长期持有 Agent Loop 细节。它更像 session runtime facade：接收用户消息、持久化、选模型、构造 conversation，然后把执行交给 `AgentLoop`。

当前 `ToolCallingLoop` 是 ReAct-style 的底层循环，不是 Plan-and-Execute。未来 Plan-and-Execute 可以把 `ToolCallingLoop` 作为每个 step 的 executor。

## 对后续设计的影响

- Sprint 5 可以继续事件化，把模型请求、工具调用、权限、预算停止都变成更稳定的 Runtime events。
- Plan-and-Execute 不需要重写工具执行，只需要组合 `AgentLoop`。
- 真正成熟的长任务还需要 context compaction、checkpoint/resume 和 cost/token budget。
