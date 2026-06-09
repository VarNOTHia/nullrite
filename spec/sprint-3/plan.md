# Sprint 3 Plan：修改工具与安全等级落地

## 本期范围

- 增加 `SecurityMode` 类型和 session 存储字段。
- 在 `.env.example` 中加入默认 `SECURITY_MODE`。
- 增加 `write_file`、`edit_file`、`delete_path`。
- 增加项目内回收站路径：`.agent-runtime/trash`。
- 扩展 Permission Engine，按 tool、path、command 和 security mode 决策。
- 扩展 `command_eval` 修改命令拦截。
- 扩展 system prompt，引导模型使用专用修改工具。
- 扩展 TUI 状态行，展示 cwd 和 security。
- 增加 `/security` 命令。
- 增加 `/security original` 和 `/security edit`。
- 增加 allow / deny / trust 审批动作。
- 增加轻量彩色 diff preview。
- 补充测试和验证文档。

## 明确不做

- 不做 OS 原生废纸篓。
- 不做 patch parser。
- 不做复杂 diff UI。
- 不做永久 allow/deny 配置。
- 不开放 shell 模式。

## 交付顺序

1. 写失败测试：工具注册、写入、编辑、回收站删除、权限模式、命令拦截、TUI 状态行。
2. 实现 session security mode 与配置默认值。
3. 实现写入/编辑/删除工具。
4. 扩展 Permission Engine。
5. 扩展 ChatRuntime 传入 session security mode。
6. 扩展 system prompt。
7. 扩展 TUI `/security` 和状态行。
8. 增加 trust 自定义策略和 diff 审批展示。
9. 更新 sprint 文档并完成验证。
