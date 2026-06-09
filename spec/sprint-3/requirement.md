# Sprint 3 Requirement：写入、编辑、回收站删除与会话安全等级

## 背景

Sprint 2 已经实现 tool calling、只读文件工具、受控 `command_eval`、权限审批和 TUI 工具状态。Sprint 3 开始进入 Coding Agent 的关键安全面：文件写入、内容编辑和删除。

本 sprint 的目标不是做完整代码编辑 Agent，而是建立“所有修改都经过 Runtime 控制面”的最小闭环：模型必须通过语义工具修改文件；命令执行不能绕过写入/删除工具；删除不直接物理删除，而是移入项目回收站；用户可以按会话安全等级决定哪些动作需要审批。

## 功能需求

- 新增写入/编辑/删除类工具：
  - `write_file`：创建或覆盖 workspace 内普通文件。
  - `edit_file`：对 workspace 内普通文件做精确内容替换，也可把匹配内容替换为空来删除内容。
  - `delete_path`：删除文件或目录时不直接 remove，而是移入项目回收站。
- 所有修改类工具必须生成可 review 的参数摘要和审批请求。
- 删除范围涉及 `.env`、`.git`、密钥文件、配置目录或系统目录时，拉到最高危险等级，强制要求用户 review 或拒绝。
- `command_eval` 需要拦截明显写入、删除、移动、覆盖、安装或修改命令，引导模型改用专用工具。
- 继续阻止 `bash`、`fish`、`zsh`、`powershell` 等 shell 绕过。
- TUI 展示当前 workspace 目录，让用户知道 Agent 正在操作哪里。
- 引入 session 级 `securityMode`：
  - `strict`：所有修改都需要批准。
  - `balanced`：写入/编辑可按规则自动执行，命令执行和删除需要审批。
  - `trusted`：普通 workspace 内写入/编辑/删除可自动执行，但最高风险动作仍强制 review 或拒绝。
- 支持 `/security` 查看和切换当前 session 安全等级。
- 支持 `/security original` 回到自定义信任策略。
- 支持 `/security edit` 创建/定位当前 session 的自定义安全配置文件。
- 修改审批不再使用 y/n，改为 allow / deny / trust。
- 修改审批展示轻量彩色 diff，覆盖写入、编辑和删除。
- system prompt 应明确：写入、编辑、删除必须使用专用工具，不要通过 `command_eval` 发散。

## 不做范围

- 不实现复杂 diff UI。
- 不实现永久全局 allow/deny 规则。
- 不实现 OS 原生废纸篓集成，只做项目内回收站。
- 不实现 patch 格式解析器；`apply_patch` 留到后续 sprint。
- 不允许 shell 模式。
- 不实现多文件事务或自动回滚。

## 成功标准

- Agent 可以通过 `write_file` 创建或覆盖普通文件。
- Agent 可以通过 `edit_file` 精确替换内容。
- Agent 可以通过 `delete_path` 把文件或目录移入 `.agent-runtime/trash`。
- `strict` 模式下所有修改工具都触发审批。
- `balanced` 模式下写入/编辑可自动允许，删除和命令执行仍审批。
- `trusted` 模式下普通修改可自动允许，但 `.env`、`.git`、系统目录和 workspace 外路径不会静默执行。
- `command_eval` 遇到 `rm`、`mv`、`cp`、`touch`、`mkdir`、`sed -i`、`git reset --hard` 等修改命令时拒绝，并提示使用专用工具。
- TUI 状态行展示当前 workspace 目录和 security mode。
- TUI 审批区能展示写入/编辑/删除的颜色 diff。
- 选择 `trust` 后，当前 session 切换为 `original`，并写入 `security-policy.json`。
- 测试、类型检查和文档交接完成。
