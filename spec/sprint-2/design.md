# Sprint 2 Design：Tool Calling、权限与 TUI 过程提示

## 核心设计判断

- Sprint 2 只实现只读项目工具和受控命令执行，不做文件编辑。
- Tool Calling 进入 Runtime 层，TUI 只展示状态、审批和最终结果。
- 工具能力优先使用 Bun/Node API 实现，减少 fish、zsh、bash 等终端适配成本。
- `command_eval` 是兜底工具，不是所有能力的统一入口。
- Sprint 2 必须引入最小 system prompt builder，避免模型把本地 Runtime 当成普通聊天网页。
- 权限判断属于 Runtime 控制面，TUI 不能绕过 `deny`。
- 工具中间输出默认进入模型上下文和 session event，不直接展示给用户。
- 用户可见层保持简洁：只显示短过程状态、审批卡片和最后一轮回答。

## 工具体系

每个工具注册时包含：

- `name`：稳定工具名，例如 `read_file`。
- `description`：给模型看的能力说明。
- `parameters`：OpenAI-compatible tool schema 的结构化参数约束。
- `safetyLevel`：默认安全等级。
- `progressText`：TUI loading 文案，例如 `reading_file...`。
- `resultVisibility`：工具结果默认是否展示给用户；Sprint 2 默认 `hidden`。
- `execute`：Runtime 执行逻辑。

## 目录细化

Sprint 2 实现后，Runtime 目录做了轻量拆分：

- `src/runtime/prompts/system-prompt.ts`：最小 system prompt builder。
- `src/runtime/tools/tool-registry.ts`：工具注册、查找和转换为模型 tool schema。
- `src/runtime/tools/permission-engine.ts`：按工具名、参数、路径和命令做 `allow`、`ask`、`deny` 判断。
- `src/runtime/tools/default-tools.ts`：第一批内置工具的 schema 与 Node API handler。
- `src/runtime/tools/workspace-paths.ts`：workspace 路径解析、敏感文件判断和默认忽略目录。
- `src/runtime/chat-runtime.ts`：模型 tool-call loop、权限审批回调、工具状态事件和最终回答输出。
- `src/runtime/openai-compatible-client.ts`：Chat Completions streaming 请求、`tools` 参数发送和 `delta.tool_calls` 拼接。

这次没有继续把工具逻辑塞进 `chat-runtime.ts`，因为工具、权限和 prompt 会在 Sprint 3 继续增长。拆成 `tools/` 和 `prompts/` 后，每块可以独立测试，也更方便下一位 Agent 直接加 `edit_file` 或 prompt profile。

第一批工具：

| Tool | 用途 | 默认等级 | 展示文案 |
| --- | --- | --- | --- |
| `list_files` | 列目录或匹配文件 | S0 allow | `listing_files...` |
| `read_file` | 读取普通文件，可带行范围 | S0 allow / S1 ask-deny | `reading_file...` |
| `search_files` | 搜索内容 | S0 allow | `searching_files...` |
| `command_eval` | 运行命令 | S3 ask | `running_command...` |

## System Prompt 设计

Sprint 2 的 system prompt 只做最小能力边界，不做复杂 prompt 框架。它应包含：

- 身份：模型运行在本地 Agent Runtime TUI 中。
- 工具能力：当前可用 `list_files`、`read_file`、`search_files`、`command_eval`。
- 行为路由：用户请求目录、文件、搜索或命令时，优先使用工具。
- 权限边界：工具可能被 Runtime 自动允许、要求用户确认或拒绝。
- 展示边界：不要把工具中间结果原样刷给用户，只基于结果给最终回答。
- 诚实边界：不要声称拥有未实现的文件编辑、patch、MCP 或后台服务能力。

最小 prompt 形态：

```text
你是运行在本地 Agent Runtime TUI 中的 Agent。
当用户请求查看目录、读取文件、搜索项目或运行命令时，优先使用可用工具。
不要要求用户自己去终端执行命令，除非相关工具不可用、权限被拒绝或用户明确要求手动命令。
工具中间结果不要直接复述给用户，只基于结果给出简洁回答。
当前版本不支持文件写入、编辑、patch、MCP 或多客户端协议服务。
```

## 安全等级

| 等级 | 含义 | 默认动作 | 示例 |
| --- | --- | --- | --- |
| S0 | workspace 内低风险只读 | `allow` | `list_files src`、`read_file src/runtime/types.ts` |
| S1 | 敏感只读或外部路径 | `ask` 或 `deny` | `.env`、`*.pem`、workspace 外路径 |
| S2 | 明确只读命令 | 精确白名单 `allow` | `pwd`、`git status --short`、`git diff --stat` |
| S3 | 会执行项目代码或产生副作用的命令 | `ask` | `bun test`、`bun run typecheck`、`npm install` |
| S4 | 高风险或破坏性动作 | `deny` 或强确认 | `rm -rf`、`sudo`、`git reset --hard`、管道安装脚本 |

## 路径与敏感文件规则

- 所有文件工具默认限制在 workspace 内。
- `external_directory` 默认 `ask`，用户明确允许前不得执行。
- 路径判断使用真实路径边界；指向 workspace 外部的 symlink 默认拒绝。
- `.env`、`.env.*`、`*.pem`、`*.key`、`id_rsa`、`id_ed25519` 默认 `deny`。
- `.env.example` 默认允许读取。
- 文件大小、搜索结果和读取行数需要限制，避免一次性塞爆上下文。

## command_eval 设计

`command_eval` 使用结构化输入：

```ts
{
  command: string;
  args?: string[];
  cwd?: string;
  timeoutMs?: number;
  shell?: boolean;
}
```

默认策略：

- `shell` 默认 `false`。
- Sprint 2 不开放 `shell: true`。
- `cwd` 必须在 workspace 内。
- `timeoutMs` 有默认上限。
- 输出有最大字节数限制。
- 只对非常明确的只读命令做精确 allow。
- `shell: true` 直接 `deny`，后续 sprint 再设计 shell 模式。

## TUI 展示设计

工具执行期间，TUI 显示一行短状态，例如：

```text
Agent is working...
listing_files...
reading_file...
running_command...
```

状态要求：

- 文案来自工具注册信息的 `progressText`。
- 多个工具调用按时间顺序短暂显示当前动作。
- 中间结果不直接渲染在对话区。
- 最终 assistant message 才进入用户可见消息流。
- 如果需要用户审批，显示简短审批卡片：工具名、原因、关键参数、允许/拒绝。
- Sprint 2 的审批只支持“允许本次”和“拒绝”，不实现 always allow。

## Session Event 设计

Sprint 2 至少记录以下事件：

- `tool_call_requested`
- `permission_decided`
- `tool_call_started`
- `tool_call_finished`
- `tool_call_failed`

事件用于审计和后续恢复，不要求在 TUI 中全部展示。

## 后续设计延展

- Sprint 3 增加 `edit_file`、`write_file`、`apply_patch`。
- Sprint 3 可以扩展 prompt profile、任务类型路由、写文件行为约束和更成熟的开发任务提示词。
- 引入更完整的 permission config 文件。
- 引入持久化 always allow/deny 规则。
- 将工具事件升级为统一 Runtime event stream。
- 将 TUI 改为协议客户端，Runtime 提供 HTTP/SSE 服务。
