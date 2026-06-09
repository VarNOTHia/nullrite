# Sprint 3 Learnings：修改能力不是工具数量问题

## 关键收获

写入、编辑和删除工具不能孤立实现。只要 `command_eval` 还可以执行 `rm`、`sed -i`、`touch` 或 shell，模型就可能绕过专用工具，导致 Runtime 的权限和 review 体系失效。

因此 Sprint 3 的核心不是“多加三个工具”，而是建立修改控制面：

- 语义工具负责修改：`write_file`、`edit_file`、`delete_path`。
- Permission Engine 负责判断：按路径、命令、工具和 session security mode 决策。
- TUI 负责展示：当前目录、安全等级、审批请求。
- Prompt 负责路由：要求模型不要通过 `command_eval` 发散。

## 关于 security mode

三档安全等级是合理的，但最宽松模式不能等于无保护：

- `strict` 适合学习和调试 Runtime，所有修改都可见。
- `balanced` 适合日常开发，普通写入/编辑不打断，删除和命令仍需要审批。
- `trusted` 适合高度信任模型时减少打断，但 `.env`、`.git`、系统路径和 workspace 外路径仍必须保留硬边界。

这个边界很重要：security mode 是用户体验层的摩擦调节，不是安全模型的总开关。

## 对后续设计的影响

- 下一步如果做 `apply_patch`，应该先做 diff review UI，否则 y/n 审批信息不够。
- 回收站需要恢复能力，否则“安全删除”只完成了一半。
- `command_eval` 的长期方向应更像受控执行环境，不应靠字符串黑名单无限扩展。

## 交互优化后的新增收获

- 审批按钮不应该只是 allow/deny。`trust` 是 Agent Runtime 里很关键的用户意图：用户不是单纯批准一次，而是在训练当前 session 的权限边界。
- `trust` 不能直接把 session 切成全局 trusted，否则会扩大授权面。更合理的是进入 `original` 自定义模式，并把被信任的 tool + target 写入配置文件。
- diff review 即使是轻量版，也比 JSON 参数预览更适合人类判断风险。颜色本身不是装饰，而是降低误批的认知成本。
- model/cwd/security 更适合放在输入框下方，作为“下一次输入会在什么上下文中发生”的提示，而不是混进对话消息或审批区。
- 用户和 Agent 的输出要在视觉上有稳定分层：独立标签、不同颜色、消息块留白，比给整段内容加重样式更克制，也更适合长文本滚动阅读。
