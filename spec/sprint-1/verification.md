# Sprint 1 Verification：验证与交接

## 历史验证记录

### 2026-06-09 Sprint 1 初始化实现

已实现：

- `AGENT.md`：项目协作规则，明确 Agent 默认使用汉语沟通。
- `spec/project-plan.md`：长期规划。
- `models.toml`：模型配置，包含 `deepseek-chat` 和 `deepseek-reasoner` 示例。
- `.env.example`：API key 和 `SESSION_DIR` 示例。
- Runtime 配置读取：`src/runtime/config.ts`。
- session 文件存储：`src/runtime/session-store.ts`。
- OpenAI-compatible Chat Completions streaming 客户端：`src/runtime/openai-compatible-client.ts`。
- Runtime 对话编排：`src/runtime/chat-runtime.ts`。
- Ink TUI：`src/tui/App.tsx` 和 `src/index.tsx`。
- slash command 解析：`src/tui/commands.ts`。

本次验证：

- `npm test`：通过，5 个测试文件、11 个测试通过。
- `npm run typecheck`：通过。
- `command -v bun`：当前环境未找到 Bun。

验证限制：

- 当前机器没有安装 Bun，因此没有执行 `bun run src/index.tsx` 的交互式 TUI 验证。
- 当前没有真实 DeepSeek/OpenAI-compatible API key，因此没有执行真实模型流式请求。
- 流式解析通过测试中的 SSE mock 覆盖。

### 2026-06-09 fish + Bun + DeepSeek 真实验证

验证环境：

- 使用 fish 执行命令。
- Bun 版本：`1.3.14`。
- `.env` 文件存在。
- fish shell 本身没有预加载 `DEEPSEEK_API_KEY`，但 Bun 运行时和 `dotenv` 会从项目 `.env` 读取配置。

本次验证：

- `fish -lc 'bun install'`：通过，生成 Bun lockfile。
- `fish -lc 'bun run test'`：通过，5 个测试文件、11 个测试通过。
- `fish -lc 'bun run typecheck'`：通过。
- 使用临时 `SESSION_DIR=.tmp/smoke-sessions` 发起真实 Runtime 请求，prompt 为“请只回复两个汉字：通过”，模型返回 `通过`。
- 检查临时 session 文件，确认写入 2 条消息：user prompt 和 assistant 回复。
- 使用临时 `SESSION_DIR=.tmp/tui-smoke-sessions` 启动 `bun run src/index.tsx`，TUI 可以渲染并完成 Runtime 初始化。

验证限制：

- 当前自动化 PTY 中输入 `/exit` 后，Ink/TextInput 没有触发 submit；已使用 `Ctrl+C` 结束 smoke 进程。
- slash command 解析本身由 `tests/commands.test.ts` 覆盖。
- 仍建议用户在真实 fish 终端中手动运行 `bun run src/index.tsx`，输入 `/help`、`/model`、`/session`、`/exit` 做一次人工确认。
- 临时 smoke session 已清理。

### 2026-06-09 TUI 输入区布局调整

调整内容：

- 输出内容区移除大边框，历史消息直接作为普通文本显示。
- 底部用户输入区改为只有上下横线边框。
- 顶部增加欢迎语和简短命令提示。
- 模型、消息数和 session 摘要移动到输入区上方的状态行。
- `dotenv` 加载改为 quiet，避免 “injected env” 日志污染 TUI。
- 新增 `src/tui/layout.ts`，把横线边框和状态行格式化提取为可测试 helper。

本次验证：

- `fish -lc 'bun run test'`：通过，6 个测试文件、14 个测试通过。
- `fish -lc 'bun run typecheck'`：通过。
- `SESSION_DIR=.tmp/ui-smoke-sessions bun run src/index.tsx`：TUI 可以启动并完成 Runtime 初始化；输出区无边框，输入区有上下横线；未再出现 dotenv 日志。

验证限制：

- TUI smoke 仍使用 `Ctrl+C` 结束进程，没有在自动化 PTY 中验证 slash command submit。

### 2026-06-09 TUI 命名与配色修正

调整内容：

- 移除截图参考里的非项目文案，assistant 展示名统一改为 `Agent`。
- 新增 `formatMessageLabel`，约束 user 显示为 `●`，assistant 显示为 `Agent`。
- 新增 `uiPalette`，把标题、正文、弱化文本、强调色、assistant 色、边框色、输入色和错误色集中管理。
- 配色从大面积黄色收敛为灰白标题、琥珀提示、绿色 assistant 标签、低饱和边框和正文灰白。

本次验证：

- `fish -lc 'bun run test'`：通过，6 个测试文件、16 个测试通过。
- `fish -lc 'bun run typecheck'`：通过。
- `rg -n` 检查项目文件：无截图参考名残留。
- TUI smoke：启动后展示 `Agent Runtime` 文案；通过临时真实模型回复恢复历史消息，确认 assistant 标签显示为 `Agent`。

## 当前交接状态

- Sprint 1 的主要代码已经落地。
- 当前阶段没有实现 Agent Loop。
- Runtime 层负责模型配置、流式请求、对话编排和 session 存储。
- TUI 层负责 Ink 展示、输入和 slash commands。
- TUI 应通过 `ChatRuntime` 门面访问 session 能力，不直接依赖 `FileSessionStore`。
- 项目配置入口是 `models.toml` 和 `.env`。
- 正式运行前需要用户本地安装 Bun，并在 `.env` 填入对应模型的 API key。

## 下一位 Agent 接手建议

- 修改 Sprint 1 功能时，同步更新本文件的验证结果。
- 如果新增 Runtime event log、tool call 或权限控制，应先和用户确认是否开启新的 sprint。
- 如果本地缺少 Bun，不要静默改成 Node 项目；可以用 Node 工具辅助验证 TypeScript，但最终运行入口仍应保持 Bun 友好。
- 如果要验证真实模型流式输出，先复制 `.env.example` 为 `.env`，填写 `DEEPSEEK_API_KEY`，然后执行 `bun run src/index.tsx`。
- 如果要完善 `/model` 和 `/session` 体验，优先考虑 Ink 内的选择器交互，但不要把模型配置或 session 读写逻辑放进 TUI 层。

## 本次验证结果

见“2026-06-09 Sprint 1 初始化实现”。
