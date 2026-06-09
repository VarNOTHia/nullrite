# Sprint 2 Learnings：Prompt、工具与权限边界

## 关键收获：不是所有“不会做”都是 tool 缺失

本次在 TUI 中询问“当前所在的这个目录有多少个文件”时，Agent 回复了通用教程，并表示自己无法访问本地文件系统。

这个现象容易被误判为“必须先实现 tool calling”。更准确的判断是：

- 当前确实没有 `list_files`、`read_file`、`search_files` 等工具，所以 Agent 不能真的统计文件。
- 但 Agent 回复通用教程、没有意识到自己运行在本地 Agent Runtime 中，主要是缺少 system prompt 导致的能力边界迷失。
- prompt 负责告诉模型“你是谁、运行在哪里、有什么能力、没有什么能力、遇到缺失能力时怎么回答”。
- tool calling 负责让模型真的执行读取目录、搜索文件、运行命令等动作。

因此，这不是单纯的模型能力问题，也不是只靠 tool calling 才能改善的问题，而是 Runtime 需要同时管理：

1. system prompt：定义身份、边界和行为规则。
2. tool registry：定义可调用能力。
3. permission engine：定义哪些能力可以自动执行，哪些必须审批。
4. TUI 展示策略：定义过程提示、中间结果隐藏和最终回答展示。

## Sprint 1 应补的 system prompt 方向

在 tool calling 还没有实现前，system prompt 应明确：

```text
你是运行在本地 Agent Runtime TUI 中的 Agent。
当前 Runtime 还没有接入文件系统工具、命令工具或 tool calling。
当用户要求读取目录、统计文件、搜索代码、运行命令时，不要给通用教程。
应明确说明当前版本还不能执行该动作，并提示该能力将在 tool calling sprint 中实现。
```

这样可以避免 Agent 把自己当成普通网页聊天助手，也能避免向用户输出一堆与当前产品无关的终端教程。

## Sprint 2 后的 system prompt 方向

当 Sprint 2 实现 `list_files`、`read_file`、`search_files` 和 `command_eval` 后，system prompt 应切换为：

```text
你是运行在本地 Agent Runtime TUI 中的 Agent。
当用户请求查看目录、读取文件、搜索项目或运行命令时，优先使用可用工具。
不要要求用户自己去终端执行命令，除非相关工具不可用、权限被拒绝或用户明确要求手动命令。
工具中间结果不要直接复述给用户，只基于结果给出简洁回答。
```

## 对后续设计的影响

- Sprint 2 不应只实现工具，还应同时引入基础 system prompt 组装。
- prompt 中必须描述当前 Runtime 的真实能力，避免模型误以为自己没有本地上下文。
- prompt 不能声称拥有未实现能力；未实现能力应明确说明“当前版本不支持”。
- tool calling 成功后，模型回答应从“教用户怎么做”转为“我已通过工具完成并给出结论”。
- 工具层需要同时有 Registry、Permission Engine 和 handler 内部防线；不能只靠模型“自觉”不读敏感文件。
- TUI 只应该展示短过程状态和审批，不应该直接拥有工具结果或权限判断。

## Sprint 2 实现后的新增收获

- `system prompt` 不是功能文案，而是 Runtime 的能力路由表。没有它，模型即使未来接上工具，也可能优先输出通用教程。
- 工具结果默认隐藏会影响流式策略：Runtime 需要先判断该轮是否包含 tool call，再决定是否把内容展示给用户。
- `command_eval` 必须后置于语义工具；否则模型会把所有问题都转成命令，权限面会迅速变大。
- 安全等级适合先保守：S0 自动允许，S3 询问，S4 拒绝。后续再做更细的持久化规则。

## 为什么命令要进入工具调用

给命令设计别名，并让它成为 tool calling 的一部分，不只是为了让模型更容易调用命令，而是为了把命令从“自由文本执行”变成 Runtime 可以治理的结构化能力。

如果直接让 Agent 在命令行里工作，模型输出的通常是一段 shell 字符串。Runtime 很难稳定判断这段字符串到底是在读取文件、运行测试、安装依赖，还是在执行高风险删除操作。命令一旦只是字符串，就很难做参数校验、权限分级、用户审批、审计记录和 TUI 过程展示。

工具调用把命令包成一个有名字、有 schema、有安全等级、有展示文案的动作。例如 `list_files`、`read_file`、`search_files` 是明确的语义工具；`command_eval` 是最后兜底。这样 Runtime 可以在执行前知道：

- 这个动作想做什么。
- 参数是否合法，路径是否在 workspace 内。
- 是否涉及 `.env`、密钥文件、workspace 外路径或 shell 模式。
- 应该自动允许、询问用户，还是直接拒绝。
- TUI 应该显示 `listing_files...` 还是 `running_command...`。
- session 里应该记录哪一次 tool call、哪一次 permission decision 和哪一次 tool result。

因此，命令别名的本质不是“快捷方式”，而是 Runtime 的能力边界。它让 Agent 从“会生成命令的聊天模型”变成“通过受控工具执行动作的本地 Agent”。这也是为什么 Sprint 2 先做 `list_files`、`read_file`、`search_files`，再把 `command_eval` 放在兜底位置：越具体的工具越容易被理解、审批和审计，越自由的命令越需要保守处理。

## 面试表达

这个问题可以总结为：

> Agent Runtime 里 prompt 不是文案装饰，而是能力边界和行为路由的一部分。工具负责执行，prompt 负责让模型知道何时该用工具、何时该承认能力缺失，以及如何把工具结果转成用户可见回答。

> 把命令设计成工具调用，是为了把不可控的 shell 字符串变成可校验、可审批、可审计的 Runtime action。命令别名不是快捷方式，而是 Agent Runtime 的安全边界和协议边界。
