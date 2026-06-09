# Agent Runtime 项目

## 语言与文档

- 本项目的规划文档、架构说明、设计决策记录默认使用中文表达。
- 代码标识符、协议字段、命令、文件路径和第三方专有名词保持英文原文。
- 架构文档应清楚区分“已确认决策”和“待确认假设”。

## 我的规划

## Agent 规划

下文暂时 DEPRECATED。

### 已确认架构方向

- 项目采用 Runtime-first 架构：Agent Runtime 是核心复用单元，TUI、Web UI、自动化任务都只是客户端。
- MVP 先做 Coding Agent：读写代码文件、搜索项目、运行命令/测试、查看 Git 状态与 diff。
- Runtime 采用“双入口同核心”：核心实现为 SDK，同时提供 `serve` 进程暴露协议服务；TUI MVP 通过协议连接服务端，不直接调用 Agent 内部逻辑。
- MVP 执行位置可以先落在本地工作区，但核心逻辑必须通过执行环境抽象访问文件系统、Shell、Git 和产物存储。
- Agent Loop 面向稳定的语义工具名，不直接面向平台命令细节；跨平台和未来云端执行通过环境适配器扩展。
- MVP 工具粒度采用“低层原语 + 少量高频复合工具”：低层原语保证灵活性，复合工具提升常见任务的一致性。
- MVP 权限模型采用规则制：支持 `allow`、`ask`、`deny`，规则可按工具名和参数摘要匹配；默认对写文件和执行命令等高风险动作请求审批。
- MVP 协议传输采用 HTTP + SSE：HTTP 负责会话创建、用户输入、审批提交和查询；SSE 负责事件流推送。事件 envelope 必须与具体传输解耦，未来可复用到 WebSocket。
- MVP 会话存储采用生产存储抽象：Runtime 通过 SessionStore、EventStore、ArtifactStore 等接口读写状态；第一版实现使用本地 SQLite 和文件产物目录，未来 Web 项目可替换为外部数据库和对象存储。
- MVP 主技术栈采用 TypeScript + Bun：Runtime SDK、Server、协议类型和第一版 TUI client 均先使用 TypeScript；TUI 只依赖公开协议，未来可以替换为 Go/Rust/其他语言客户端。
- MVP 模型层采用 AI SDK Core + `@ai-sdk/openai-compatible`：Runtime 内部维护 ModelGateway、模型配置档案、能力矩阵和标准模型事件；LiteLLM、OpenRouter、Ollama、DeepSeek 等可作为 OpenAI-compatible 上游接入，但不作为必选依赖。

### Claude Code 参考原则

- 参考 Claude Code 的工具设计取向：优先提供 `Read`、`Write`、`Edit`、`Bash`、`Glob`、`Grep` 这一类稳定、可组合的内建工具，而不是只暴露任意 Shell。
- 参考 Claude Code 的权限设计取向：工具调用必须可配置 allow、ask、deny；高风险工具默认需要审批；审批结果需要能进入会话事件流。
- 参考 Claude Code 的会话设计取向：Session 应支持持续上下文、恢复、事件流输出和非交互执行。
- 参考 Claude Code 的控制面设计取向：预留 hooks/checkpoint/usage/observability 这类横切能力，但 MVP 只实现必要骨架。
- MCP 作为未来扩展入口，不作为 MVP 内建工具体系的替代；本项目先定义自己的 Agent Runtime 协议和语义工具词汇表。

### OpenCode 参考原则

- 参考 OpenCode 的 client/server 取向：TUI 启动时可以同时启动本地 server，但 TUI 仍然只是连接 server 的客户端；`serve` 可以单独作为 headless Runtime 服务运行。
- 参考 OpenCode 的 OpenAPI-first 取向：协议服务应暴露可查看、可生成 SDK 的 OpenAPI 规范；TUI、Web UI、脚本和未来外部集成都应优先消费生成出来的类型安全客户端。
- 参考 OpenCode 的事件流取向：保留全局事件流和会话事件流；事件是客户端刷新 UI、展示工具进度、处理权限请求的主渠道。
- 参考 OpenCode 的项目 API 取向：Runtime API 不只暴露聊天接口，也应暴露项目、路径、VCS、文件搜索、会话、消息、权限、工具、日志等面向客户端的资源。
- 参考 OpenCode 的工具目录取向：内建工具以 `bash`、`edit`、`write`、`read`、`grep`、`glob`、`apply_patch`、`todowrite`、`question` 等稳定能力为主；LSP、MCP、自定义工具作为可扩展能力。
- 参考 OpenCode 的权限配置取向：权限可以按工具名和输入模式配置，支持全局默认、工具级规则、外部目录规则和会话内“本次/总是/拒绝”审批结果。
- 本项目不照搬 OpenCode 的默认安全姿态；MVP 默认应比 OpenCode 更保守：只读默认允许，写入、外部目录、Shell 执行默认 ask，敏感文件默认 deny。

### 关键边界

- Agent Loop 不直接调用操作系统 API、文件系统 API、Shell 或 Git 命令，必须通过 Tool Registry 和 Execution Environment。
- TUI 不拥有核心业务逻辑，只负责会话展示、输入、审批、事件订阅和结果呈现。
- 协议层应围绕 Session、Event、Tool、Permission、Artifact、Checkpoint 等概念设计。
- 权限判断属于 Runtime 控制面：TUI 只能呈现审批请求并提交用户选择，不能绕过 Runtime 的 `deny` 或策略规则。
- 协议事件必须使用稳定 envelope，包含事件 ID、会话 ID、类型、时间戳和 payload；客户端不得依赖服务端内部对象结构。
- 会话恢复、事件回放、审批记录和产物索引必须从存储接口读取，不能依赖进程内内存状态作为唯一事实来源。
- TypeScript 类型定义和 OpenAPI schema 是协议契约的一部分；客户端共享类型必须来自协议生成或稳定公共包，不能 import Runtime 内部实现。
- Agent Loop 不直接依赖具体模型 SDK；所有模型调用必须经过 ModelGateway，并转换成 Runtime 标准事件。
