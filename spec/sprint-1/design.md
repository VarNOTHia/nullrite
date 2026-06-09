# Sprint 1 Design：本地对话 TUI 初始化设计

## 核心设计判断

- Sprint 1 只实现 chat runtime skeleton，不实现 Agent Loop。
- TUI 通过 Runtime API 发送消息、切换模型和恢复 session，不直接读写 session 文件。
- 模型配置放在 `models.toml`，敏感 key 仍通过 `.env` 的环境变量读取。
- 模型请求采用 OpenAI-compatible Chat Completions streaming：`POST /chat/completions`，请求体包含 `model`、`messages`、`stream: true`，仅当模型配置允许时发送 `reasoning_effort`。
- session 使用目录结构存储，便于后续追加 event log、artifact 和 tool call 文件。

## 配置设计

`models.toml` 以模型名称为 key：

```toml
default_model = "deepseek-chat"

[models.deepseek-chat]
name = "deepseek-chat"
display_name = "DeepSeek Chat"
api_model = "deepseek-chat"
base_url = "https://api.deepseek.com/v1"
api_key_env = "DEEPSEEK_API_KEY"
supports_reasoning_effort = false

[models.deepseek-reasoner]
name = "deepseek-reasoner"
display_name = "DeepSeek Reasoner"
api_model = "deepseek-reasoner"
base_url = "https://api.deepseek.com/v1"
api_key_env = "DEEPSEEK_API_KEY"
supports_reasoning_effort = true
reasoning_efforts = ["low", "medium", "high"]
default_reasoning_effort = "medium"
```

`.env` 示例：

```env
DEEPSEEK_API_KEY=
SESSION_DIR=.agent-runtime/sessions
```

## Session 结构

每个 session 对应一个 UUID 目录：

```text
.agent-runtime/sessions/
  <session-id>/
    session.json
```

`session.json` 保存：

- `id`
- `title`
- `createdAt`
- `updatedAt`
- `modelName`
- `reasoningEffort`
- `messages`

## 命令设计

- `/model`：展示可用模型和用法。
- `/model <name>`：切换模型；如果模型支持推理强度则使用默认推理强度。
- `/model <name> <reasoning_effort>`：切换模型和推理强度。
- `/session`：展示可恢复 session。
- `/session <id>`：恢复 session。
- `/session new`：创建新 session。
- `/help`：展示命令帮助。
- `/exit` 或 `/quit`：退出程序。

## 后续设计延展

- 将模型增量输出沉淀为 Runtime event。
- 把 session message 存储拆为 event log + materialized session。
- 增加 tool call、permission request 和 artifact。
- 增加 HTTP/SSE runtime server，让 TUI 只作为协议客户端。
