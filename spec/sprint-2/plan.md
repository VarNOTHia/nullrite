# Sprint 2 Plan：Tool Calling 与受控命令执行

## 业务动机

Agent Runtime 需要从“只会聊天”进入“能观察项目并执行受控动作”的阶段。Sprint 2 通过只读项目工具和受控命令执行，建立 Tool Registry、Permission Engine、Tool Calling Runtime 和 TUI 审批链路，为后续文件编辑和真正 Coding Agent 打基础。

## 本期范围

- 定义 tool call、tool result、permission decision 和 tool event 类型。
- 实现最小 system prompt builder，声明本地 Runtime 身份、工具能力和能力边界。
- 实现 Tool Registry。
- 实现 Permission Engine。
- 实现 `list_files`、`read_file`、`search_files`。
- 实现 `command_eval`，默认 ask。
- 接入模型 tool calling。
- TUI 展示工具 loading 状态。
- TUI 支持工具审批。
- 隐藏中间工具输出，只展示最终 assistant 回复。
- session 记录工具调用和权限事件。
- 补充测试和 smoke 验证。

## 明确不做

- 不做文件编辑。
- 不做 apply_patch。
- 不做 MCP。
- 不做 HTTP/SSE server。
- 不做复杂权限配置页面。
- 不做永久权限规则存储。
- 不做复杂 prompt profile、提示词版本管理或自动 prompt 优化。

## 未来可以做

- Sprint 3 增加编辑工具和 patch 工具。
- 后续增加完整 Runtime event stream。
- 后续增加 permission config 文件。
- 后续增加协议服务和多客户端。
- 后续增加更完整的审计和 checkpoint。
- Sprint 3 可以引入更完整的 prompt 策略，配合写文件和 patch 工具。

## 成功标准

- Agent 能自动使用只读工具理解项目。
- Agent 不再把自己当成普通网页聊天助手；遇到目录、文件、搜索和命令需求时会优先走工具。
- Agent 请求运行命令时，Runtime 能按规则 allow、ask 或 deny。
- 用户能在 TUI 中看到简短工具过程提示。
- 用户不会被中间 stdout、stderr 或搜索结果刷屏。
- 最终回答能利用工具结果。
- 敏感文件和外部路径不会被自动读取。
- 高风险命令不会被自动执行。
- 测试和类型检查通过。

## 交付顺序

1. 补充 Sprint 2 类型：tool call、tool result、permission decision、tool event。
2. 实现最小 system prompt builder。
3. 实现 Tool Registry 和工具元数据。
4. 实现 Permission Engine 和默认规则。
5. 实现文件工具。
6. 实现 `command_eval`。
7. 扩展 ChatRuntime，支持模型工具调用循环。
8. 扩展 session 存储，记录工具事件。
9. 扩展 TUI，显示工具 loading 状态和审批请求。
10. 补充单元测试和 Runtime smoke 测试。
11. 更新 `verification.md`。

## 已确认取舍

- Sprint 2 不实现 `always allow`。
- 审批交互采用简单按键选择：允许本次 / 拒绝。
- `command_eval` 的 shell 模式不在 Sprint 2 开放。
- Sprint 2 做最小 system prompt builder；更多操作和复杂 prompt 策略放 Sprint 3。
