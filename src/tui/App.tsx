import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useApp, useInput } from "ink";
import TextInput from "ink-text-input";
import { PRODUCT_NAME } from "../brand.js";
import { createRuntime } from "../runtime/bootstrap.js";
import { applySlashCommand } from "./commands.js";
import {
  createHorizontalBorder,
  formatApprovalDiffPreview,
  formatInputContextLine,
  formatMessageLabel,
  messageBlockSpacing,
  parseMessageContent,
  uiPalette
} from "./layout.js";
import type { RuntimeConfig, Session, SessionSummary } from "../runtime/types.js";
import type { ChatRuntime, ToolApprovalDecision, ToolApprovalRequest } from "../runtime/chat-runtime.js";
import type { MessageSpan } from "./layout.js";

interface RuntimeBundle {
  config: RuntimeConfig;
  runtime: ChatRuntime;
}

type StatusKind = "info" | "error";

export function App() {
  const { exit } = useApp();
  const columns = process.stdout.columns ?? 80;
  const [bundle, setBundle] = useState<RuntimeBundle | undefined>();
  const [session, setSession] = useState<Session | undefined>();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<{ kind: StatusKind; message: string }>({
    kind: "info",
    message: "正在初始化 Runtime..."
  });
  const [streamingText, setStreamingText] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<ToolApprovalRequest | undefined>();
  const approvalResolver = useRef<((decision: ToolApprovalDecision) => void) | undefined>(undefined);

  useInput(
    (approvalInput, key) => {
      if (!pendingApproval || !approvalResolver.current) {
        return;
      }
      const resolveApproval = approvalResolver.current;
      const normalized = approvalInput.toLowerCase();
      if (normalized === "a") {
        resolveApproval({ action: "allow" });
        approvalResolver.current = undefined;
        setPendingApproval(undefined);
        setStatus({ kind: "info", message: `${pendingApproval.toolName} 已允许本次执行。` });
      } else if (normalized === "t") {
        resolveApproval({ action: "trust" });
        approvalResolver.current = undefined;
        setPendingApproval(undefined);
        setStatus({ kind: "info", message: `${pendingApproval.toolName} 已加入当前 session 信任规则。` });
      } else if (normalized === "d" || key.escape) {
        resolveApproval({ action: "deny" });
        approvalResolver.current = undefined;
        setPendingApproval(undefined);
        setStatus({ kind: "info", message: `${pendingApproval.toolName} 已拒绝。` });
      }
    },
    { isActive: Boolean(pendingApproval) }
  );

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const created = await createRuntime();
        const restoredSessions = await created.runtime.listSessions();
        const activeSession =
          restoredSessions.length > 0
            ? await created.runtime.getSession(restoredSessions[0]!.id)
            : await created.runtime.createSession({
                modelName: created.config.defaultModelName,
                securityMode: created.config.defaultSecurityMode
              });
        if (cancelled) {
          return;
        }
        setBundle(created);
        setSession(activeSession);
        setSessions(await created.runtime.listSessions());
        setStatus({
          kind: "info",
          message: "输入消息开始对话，或输入 /help 查看命令。"
        });
      } catch (error) {
        setStatus({ kind: "error", message: formatError(error) });
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleMessages = useMemo(() => session?.messages.slice(-10) ?? [], [session]);
  const borderWidth = Math.max(30, columns - 2);
  const inputBorder = createHorizontalBorder(borderWidth);
  const inputContextLine = formatInputContextLine({
    modelName: session?.modelName,
    reasoningEffort: session?.reasoningEffort,
    cwd: bundle?.config.cwd,
    securityMode: session?.securityMode
  });

  async function refreshActiveSession(runtime: ChatRuntime, sessionId: string) {
    const nextSession = await runtime.getSession(sessionId);
    setSession(nextSession);
    setSessions(await runtime.listSessions());
  }

  async function handleSubmit(value: string) {
    const trimmed = value.trim();
    setInput("");
    if (!trimmed || !bundle || !session || isBusy) {
      return;
    }

    if (trimmed.startsWith("/")) {
      await handleCommand(trimmed, bundle, session);
      return;
    }

    setIsBusy(true);
    setStreamingText("");
    setStatus({ kind: "info", message: "Agent 正在回复..." });
    try {
      for await (const event of bundle.runtime.sendMessage({
        sessionId: session.id,
        content: trimmed,
        approveToolCall: requestToolApproval
      })) {
        if (event.visibility !== "user") {
          continue;
        }
        if (event.type === "model.text.delta") {
          setStreamingText((current) => current + (event.content ?? ""));
        }
        if (event.type === "tool.status.changed") {
          setStatus({ kind: "info", message: event.progressText ?? "工具正在执行..." });
        }
        if (event.type === "agent.loop.status") {
          setStatus({ kind: "info", message: event.message ?? event.code ?? "Agent Loop 状态已更新。" });
        }
      }
      setStreamingText("");
      await refreshActiveSession(bundle.runtime, session.id);
      setStatus({ kind: "info", message: "回复完成。" });
    } catch (error) {
      setStatus({ kind: "error", message: formatError(error) });
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCommand(command: string, currentBundle: RuntimeBundle, currentSession: Session) {
    const result = applySlashCommand({
      input: command,
      config: currentBundle.config,
      sessions
    });

    switch (result.type) {
      case "none":
        return;
      case "info":
      case "error":
        setStatus({ kind: result.type, message: result.message });
        return;
      case "exit":
        setStatus({ kind: "info", message: result.message });
        exit();
        return;
      case "new-session": {
        const nextSession = await currentBundle.runtime.createSession({
          modelName: currentBundle.config.defaultModelName,
          securityMode: currentBundle.config.defaultSecurityMode
        });
        setSession(nextSession);
        setSessions(await currentBundle.runtime.listSessions());
        setStatus({ kind: "info", message: result.message });
        return;
      }
      case "restore-session": {
        const nextSession = await currentBundle.runtime.getSession(result.sessionId);
        setSession(nextSession);
        setSessions(await currentBundle.runtime.listSessions());
        setStatus({ kind: "info", message: result.message });
        return;
      }
      case "set-model": {
        const nextSession = await currentBundle.runtime.updateSessionSettings(currentSession.id, {
          modelName: result.modelName,
          reasoningEffort: result.reasoningEffort
        });
        setSession(nextSession);
        setSessions(await currentBundle.runtime.listSessions());
        setStatus({ kind: "info", message: result.message });
        return;
      }
      case "set-security": {
        const nextSession = await currentBundle.runtime.updateSessionSecurityMode(
          currentSession.id,
          result.securityMode
        );
        setSession(nextSession);
        setSessions(await currentBundle.runtime.listSessions());
        setStatus({ kind: "info", message: result.message });
        return;
      }
      case "edit-security": {
        const policyPath = await currentBundle.runtime.ensureSessionSecurityPolicy(currentSession.id);
        setStatus({ kind: "info", message: `${result.message} ${policyPath}` });
        return;
      }
    }
  }

  function requestToolApproval(request: ToolApprovalRequest): Promise<ToolApprovalDecision> {
    setPendingApproval(request);
    setStatus({ kind: "info", message: `${request.toolName} 需要确认。allow(a) / deny(d) / trust(t)` });
    return new Promise((resolve) => {
      approvalResolver.current = resolve;
    });
  }

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      <Text color={uiPalette.title}>{PRODUCT_NAME}</Text>
      <Text color={uiPalette.accent}>/model  /session  /security  /help</Text>
      <Text color={uiPalette.border}>{inputBorder}</Text>
      <Box flexDirection="column" minHeight={10}>
        {visibleMessages.length === 0 ? <Text color={uiPalette.muted}>No messages yet.</Text> : null}
        {visibleMessages.map((message) => (
          <Box key={message.id} flexDirection="column" marginBottom={messageBlockSpacing}>
            <Text color={message.role === "user" ? uiPalette.accent : uiPalette.assistant}>
              {formatMessageLabel(message.role)}
            </Text>
            <MessageContent content={message.content} />
          </Box>
        ))}
        {streamingText ? (
          <Box flexDirection="column" marginBottom={messageBlockSpacing}>
            <Text color={uiPalette.assistant}>{formatMessageLabel("assistant")}</Text>
            <MessageContent content={streamingText} />
          </Box>
        ) : null}
      </Box>
      <Text color={uiPalette.border}>{inputBorder}</Text>
      {pendingApproval ? (
        <Box flexDirection="column">
          <Text color={uiPalette.accent}>
            Review {pendingApproval.toolName} [{pendingApproval.safetyLevel}]
          </Text>
          <Text color={uiPalette.muted}>{pendingApproval.reason}</Text>
          {formatApprovalDiffPreview(pendingApproval.preview).map((line, index) => (
            <Text key={`${index}-${line.text}`} color={line.color}>
              {line.text}
            </Text>
          ))}
          <Text color={uiPalette.muted}>allow(a) / deny(d) / trust(t)</Text>
        </Box>
      ) : null}
      <Text color={status.kind === "error" ? uiPalette.error : uiPalette.accent}>{status.message}</Text>
      <Box flexDirection="row" flexWrap="wrap">
        <Text color={uiPalette.input}>{isBusy ? "…" : "❯"} </Text>
        <TextInput value={input} onChange={setInput} onSubmit={handleSubmit} focus={!isBusy} />
      </Box>
      <Text color={uiPalette.border}>{inputBorder}</Text>
      <Text color={uiPalette.input}>{inputContextLine}</Text>
    </Box>
  );
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function MessageContent({ content }: { content: string }) {
  return (
    <>
      {parseMessageContent(content).map((line, index) => {
        const key = `${index}-${line.kind}`;
        if (line.kind === "blank") {
          return <Text key={key}> </Text>;
        }
        if (line.kind === "heading") {
          const marker = line.depth && line.depth > 1 ? "▪ " : "■ ";
          return (
            <Text key={key} color={uiPalette.heading} bold>
              {marker}
              <MessageSpans spans={line.spans} defaultColor={uiPalette.heading} />
            </Text>
          );
        }
        if (line.kind === "list") {
          return (
            <Text key={key}>
              <Text color={uiPalette.listMarker}>• </Text>
              <MessageSpans spans={line.spans} defaultColor={uiPalette.text} />
            </Text>
          );
        }
        if (line.kind === "quote") {
          return (
            <Text key={key}>
              <Text color={uiPalette.quote}>│ </Text>
              <MessageSpans spans={line.spans} defaultColor={uiPalette.quote} />
            </Text>
          );
        }
        if (line.kind === "code") {
          return (
            <Text key={key}>
              <Text color={uiPalette.codeBorder}>│ </Text>
              <Text color={uiPalette.code}>{line.spans.map((span) => span.text).join("")}</Text>
            </Text>
          );
        }
        return (
          <Text key={key}>
            <MessageSpans spans={line.spans} defaultColor={uiPalette.text} />
          </Text>
        );
      })}
    </>
  );
}

function MessageSpans({ spans, defaultColor }: { spans: MessageSpan[]; defaultColor: string }) {
  return (
    <>
      {spans.map((span, index) => {
        if (span.kind === "inlineCode") {
          return (
            <Text key={`${index}-${span.text}`} color={uiPalette.inlineCode}>
              `{span.text}`
            </Text>
          );
        }
        if (span.kind === "bold") {
          return (
            <Text key={`${index}-${span.text}`} color={defaultColor} bold>
              {span.text}
            </Text>
          );
        }
        return (
          <Text key={`${index}-${span.text}`} color={defaultColor}>
            {span.text}
          </Text>
        );
      })}
    </>
  );
}
