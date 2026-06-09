# Sprint 3 Verification：验证与交接

## 当前状态

Sprint 3 已完成首版实现与一次交互优化：写入、编辑、回收站删除、命令绕过拦截、session security mode、TUI 当前目录展示、彩色 diff 审批和 trust 自定义策略已经落地。

## 已实现文件

- `src/runtime/types.ts`：新增 `SecurityMode`，session 和 session summary 增加 `securityMode`。
- `src/runtime/config.ts`：读取 `SECURITY_MODE`，默认 `strict`。
- `src/runtime/session-store.ts`：创建、恢复和更新 session security mode；维护 session 级 `security-policy.json`。
- `src/runtime/tools/default-tools.ts`：新增 `write_file`、`edit_file`、`delete_path`，删除移动到 `.agent-runtime/trash`。
- `src/runtime/tools/workspace-paths.ts`：新增 writable path 和 protected mutation path 判断。
- `src/runtime/tools/permission-engine.ts`：按 security mode、路径和命令类型决策，拦截写/删/编辑命令绕过。
- `src/runtime/prompts/system-prompt.ts`：提示模型写入、编辑、删除必须使用专用工具。
- `src/runtime/chat-runtime.ts`：将 session security mode 传入 Permission Engine；支持 `allow`、`deny`、`trust`；为审批请求生成 diff preview。
- `src/tui/commands.ts`：新增 `/security`。
- `src/tui/layout.ts`、`src/tui/App.tsx`：审批区展示彩色 diff；对话区拉开消息间距，用户/Agent 输出用独立标签区分；输入框下方展示 model、reasoning、security 和 cwd。
- `.env.example`：示例 key 改为空占位，增加 `SECURITY_MODE=strict`。

## 验证结果

- `/Users/fty/.bun/bin/bun run test`：通过，8 个测试文件，42 个测试。
- `/Users/fty/.bun/bin/bun run typecheck`：通过。
- `rg -n "Hermes|hermes|TODO|TBD" src tests AGENT.md package.json || true`：无输出。
- `SESSION_DIR=.tmp/tui-sprint3-opt-smoke SECURITY_MODE=strict /Users/fty/.bun/bin/bun run src/index.tsx`：早期 Sprint 3 交互优化 smoke 通过；TUI 可以启动并完成 Runtime 初始化；随后已中断并清理临时 session。
- `SESSION_DIR=.tmp/tui-ui-polish-smoke SECURITY_MODE=strict /Users/fty/.bun/bin/bun run src/index.tsx`：TUI 可以启动并完成 Runtime 初始化；输入框下方显示 `deepseek-chat | security: strict | cwd: agent-runtime`；随后已中断并清理临时 session。

## 当前行为说明

- `write_file` 可以创建缺失父目录并写入完整文本内容。
- `edit_file` 使用精确 `oldString` 替换，找不到内容会失败；`newString` 为空时可删除匹配内容。
- `delete_path` 使用 `rename` 移动到 `.agent-runtime/trash`，不直接物理删除。
- `strict`：所有修改工具需要审批。
- `balanced`：普通写入/编辑自动允许，删除和命令执行审批。
- `trusted`：普通 workspace 内修改可自动允许，但 `.env`、`.git`、workspace 外路径和系统目录仍不会静默执行。
- `original`：使用当前 session 的 `security-policy.json` 中的自定义 trust rule；未命中规则时按 `strict` 基线处理。
- 审批操作：
  - `allow(a)`：仅允许本次。
  - `deny(d)`：拒绝本次。
  - `trust(t)`：允许本次，并把当前 tool + target 写入 session policy。
- `/security edit` 会创建/定位当前 session 的 `security-policy.json`，用于手动编辑自定义规则。
- `command_eval` 拦截 `rm`、`rmdir`、`mv`、`cp`、`mkdir`、`touch`、`truncate`、`tee`、`sed -i`、`perl -pi`、`git clean`、`git reset --hard` 等修改命令，并提示使用专用工具。
- shell/launcher 命令仍被阻止：`sh`、`bash`、`zsh`、`fish`、`pwsh`、`powershell`、`cmd`、`env`。

## 已知缺口

- TUI diff review 是轻量版，不是完整 patch view；长内容会截断。
- 回收站目前只支持移入，不支持恢复、清空和可视化审计。
- `edit_file` 只支持精确字符串替换，不支持 patch。
- `trust` rule 当前粒度是 tool + target，尚不支持 glob、目录级信任、过期时间或撤销 UI。
- `trusted` 和 `original` 仍然依赖 Permission Engine 的命令识别规则；后续应加入更强的 command parser 或只允许白名单命令。
- 未做真实模型 API tool-call smoke，当前依赖单元测试和 Runtime stub 验证。
