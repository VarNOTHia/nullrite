# Nullrite 项目协作规则

## 沟通与文档语言

- Agent 默认使用汉语与用户沟通。
- 项目规划、架构说明、设计决策、sprint 交接文档默认使用中文。
- 代码标识符、协议字段、命令、文件路径、包名和第三方专有名词保持英文原文。
- 文档应清楚区分“已确认决策”“本期不做”和“未来可以做”。

## 项目目标

本项目名为 Nullrite，用于学习和展示 Agent Runtime 的工程化开发。用户负责提出 sprint 目标和设计判断，Agent 负责实现 demo、补充测试、做架构 review，并把结果沉淀为下一位 Agent 可接手的交接文档。

当前阶段先从本地对话 TUI 开始，逐步演进出 Runtime 的核心概念：模型配置、流式事件、session 存储、命令控制、后续工具调用、权限和执行环境。

## Sprint 文档约定

- 长期规划写入 `spec/project-plan.md`。
- 每个较大的功能 sprint 使用 `spec/sprint-N/` 目录。
- sprint 目录至少包含：
  - `requirement.md`：背景、该做什么、不做什么、成功标准、待确认项。
  - `design.md`：核心设计判断、边界、数据结构、接口或命令概览、后续延展。
  - `plan.md`：业务动机、本期范围、明确不做、未来可以做、交付顺序。
  - `verification.md`：验证命令、验证结果、当前交接状态、下一位 Agent 接手建议。
- 小修复可以只更新对应 sprint 的 `verification.md`，不用强行开启新 sprint。

## 工程边界

- TUI 层只负责输入、展示、命令交互和用户可见状态。
- Runtime/Agent 层负责模型调用、流式输出、session 读写和后续工具调度。
- TUI 不应直接读写 session 文件或直接拼装模型 API 请求。
- Agent Loop 通过 `AgentLoop` interface 抽象；当前默认实现是 `ToolCallingLoop`，后续 Plan-and-Execute 应复用该底层 loop。
- Loop 安全不只依赖单一轮次上限；默认使用 `AgentLoopBudget` 和 `LoopGuard` 控制 round、tool call、运行时间、idle、重复调用和连续错误。
- Sprint 1 不实现 Agent Loop、工具调用、权限审批、MCP、HTTP server 或多客户端协议。
- 后续复杂任务可以使用多 Agent 拆分，但架构决策和最终交接由主 Agent 收口。

## 验证要求

- 修改代码后应优先运行与本次变更相关的测试、类型检查和必要的手动验证。
- 如果本地缺少 Bun 或模型 API key，应在 `verification.md` 和最终回复中明确说明验证限制。
- 不要只依赖历史验证记录；继续修改时应重新运行相关命令。
