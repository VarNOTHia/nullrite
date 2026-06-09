# Sprint 1 Plan：本地对话 TUI 初始化

## 业务动机

本 sprint 是 Agent Runtime 学习项目的第一个可运行闭环。它用一个本地对话 TUI 串起模型配置、流式输出和 session 持久化，为后续 Runtime event、Agent Loop、工具调用和权限控制打基础。

## 本期范围

- 创建 Bun + TypeScript 项目骨架。
- 创建 `AGENT.md` 和 `spec/` 文档。
- 创建 `models.toml` 和 `.env.example`。
- 实现模型配置读取和校验。
- 实现 session 文件存储。
- 实现 OpenAI-compatible Chat Completions streaming 客户端。
- 实现 Runtime 层发送消息并保存 assistant 回复。
- 实现 Ink TUI 对话界面。
- 实现 `/model` 和 `/session` 命令。
- 补充单元测试、类型检查和交接验证记录。

## 明确不做

- 不做 Agent Loop。
- 不做工具调用和权限审批。
- 不做 HTTP/SSE server。
- 不做多 Agent 并行开发，除非后续复杂度明显上升。
- 不做生产级 TUI 交互细节。

## 未来可以做

- Sprint 2 可以优先把流式输出抽象成 Runtime event log。
- 后续可以增加工具注册表和执行环境抽象。
- 后续可以增加审批流和安全策略。
- 后续可以增加 headless runtime server。

## 成功标准

- `models.toml` 可以被正确加载。
- session 可以创建、保存、列出、恢复。
- OpenAI-compatible SSE chunk 可以解析出文本增量。
- TUI 可以输入普通消息并流式显示 assistant 回复。
- `/model` 可以切换模型和 reasoning effort。
- `/session` 可以查看和恢复 session。
- 验证命令结果记录到 `verification.md`。

## 交付顺序

1. 建立文档、配置、测试和项目骨架。
2. 用测试约束模型配置读取。
3. 用测试约束 session 存储。
4. 用测试约束 OpenAI-compatible streaming 解析。
5. 用测试约束 `/model` 和 `/session` 命令解析。
6. 实现 Runtime 层。
7. 实现 Ink TUI。
8. 运行测试和类型检查。
9. 更新 `verification.md`。

## 待确认项

- 用户本地是否安装 Bun；当前开发环境暂未检测到 Bun。
- DeepSeek v4 的具体模型名称和 reasoning effort 兼容字段是否完全沿用 `reasoning_effort`。
