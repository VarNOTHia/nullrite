# Sprint 3 Design：修改工具、回收站与 Security Mode

## 设计评价

用户提出的设计是合理的：写入、编辑、删除和命令绕过必须一起设计，否则模型会在 `command_eval` 里逃开专用工具，Runtime 的权限系统就会变成摆设。

本期做两点收紧：

- “最宽松”安全等级不是关闭安全系统。它只允许普通 workspace 内修改自动执行；`.env`、`.git`、workspace 外路径、系统目录和 shell 绕过仍必须强制 review 或拒绝。
- 删除不做物理删除。`delete_path` 只移动到项目内 `.agent-runtime/trash/<timestamp>-<name>`，后续 sprint 再做恢复、清空和审计 UI。

## 新增工具

| Tool | 用途 | 默认等级 | 展示文案 |
| --- | --- | --- | --- |
| `write_file` | 创建或覆盖普通文件 | S3 | `writing_file...` |
| `edit_file` | 精确替换文件内容 | S3 | `editing_file...` |
| `delete_path` | 移入项目回收站 | S4 | `moving_to_trash...` |

## Security Mode

| Mode | 行为 |
| --- | --- |
| `strict` | 所有修改工具和非白名单命令都需要用户批准。 |
| `balanced` | 普通 `write_file` / `edit_file` 可自动允许；`delete_path` 和 `command_eval` 仍需审批。 |
| `trusted` | 普通 workspace 内修改和命令可自动允许；最高风险目标仍强制 review 或拒绝。 |

最高风险目标包括：

- `.env`、`.env.*`、密钥文件。
- `.git` 目录或其子路径。
- workspace 外路径或 symlink 真实路径逃逸。
- 系统目录，例如 `/`, `/etc`, `/System`, `/usr`, `/bin`, `/sbin`, `/Library`。

## 命令拦截

`command_eval` 继续保留，但不承担写入/删除职责。遇到明显修改命令时，Permission Engine 返回 `deny`，reason 中提示使用专用工具：

- 删除：`rm`、`rmdir`、`git clean`。
- 移动/覆盖：`mv`、`cp`。
- 创建/修改：`touch`、`mkdir`、`truncate`、`tee`。
- 批量编辑：`sed -i`、`perl -pi`。
- 高风险 Git：`git reset --hard`、`git checkout -- <path>`。
- shell/launcher：`sh`、`bash`、`zsh`、`fish`、`pwsh`、`powershell`、`cmd`、`env`。

## TUI

- 状态行展示 `cwd` 和 `security`。
- `/security` 展示当前安全等级和可选值。
- `/security <strict|balanced|trusted>` 修改当前 session 的安全等级。
- `/security original` 回到当前 session 的自定义信任规则。
- `/security edit` 创建/定位当前 session 的 `security-policy.json`。
- 审批 UI 不再使用 y/n，而是 `allow(a)`、`deny(d)`、`trust(t)`。
- `trust` 会把当前 tool + target 写入 session 的 `security-policy.json`，并将 session security mode 切到 `original`。
- 审批 UI 展示轻量 diff：
  - `write_file`：绿色新增内容。
  - `edit_file`：红色旧内容、绿色新内容。
  - `delete_path`：红色删除目标。
- 当前布局改为顶部上下文、中央对话、底部审批与输入，避免状态信息夹在回答内容中间。

## 后续延展

- `apply_patch` 和 multi-file transaction。
- 更完整的 diff review UI。
- 回收站恢复、清空、审计面板。
- 更细粒度的 trust rule，例如 glob、目录级规则、过期时间和撤销 UI。
