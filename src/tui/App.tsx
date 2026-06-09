import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useApp, useInput } from "ink";
import TextInput from "ink-text-input";
import { createRuntime } from "../runtime/bootstrap.js";
import { applySlashCommand } from "./commands.js";
import { createHorizontalBorder, formatMessageLabel, formatStatusLine, uiPalette } from "./layout.js";
import type { RuntimeConfig, Session, SessionSummary } from "../runtime/types.js";
import type { ChatRuntime, ToolApprovalDecision, ToolApprovalRequest } from "../runtime/chat-runtime.js";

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
      if (normalized === "y") {
        resolveApproval({ approved: true });
        approvalResolver.current = undefined;
        setPendingApproval(undefined);
        setStatus({ kind: "info", message: `${pendingApproval.toolName} 已允许本次执行。` });
      } else if (normalized === "n" || key.escape) {
        resolveApproval({ approved: false });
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
            : await created.runtime.createSession({ modelName: created.config.defaultModelName });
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
  const messageCount = session?.messages.length ?? 0;
  const statusLine = formatStatusLine({
    modelName: session?.modelName,
    reasoningEffort: session?.reasoningEffort,
    messageCount,
    sessionId: session?.id,
    busy: isBusy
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
        if (event.type === "assistant_delta") {
          setStreamingText((current) => current + event.content);
        }
        if (event.type === "tool_status") {
          setStatus({ kind: "info", message: event.progressText });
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
          modelName: currentBundle.config.defaultModelName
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
    }
  }

  function requestToolApproval(request: ToolApprovalRequest): Promise<ToolApprovalDecision> {
    setPendingApproval(request);
    setStatus({ kind: "info", message: `${request.toolName} 需要确认。按 y 允许本次，按 n 拒绝。` });
    return new Promise((resolve) => {
      approvalResolver.current = resolve;
    });
  }

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      <Text color={uiPalette.title}>Welcome to Agent Runtime! Type your message or /help for commands.</Text>
      <Text color={uiPalette.accent}>Tip: /model switches models, /session restores conversations.</Text>
      <Box height={1} />
      <Box flexDirection="column" minHeight={10}>
        {visibleMessages.length === 0 ? <Text color={uiPalette.muted}>No messages yet.</Text> : null}
        {visibleMessages.map((message) => (
          <Text key={message.id}>
            <Text color={message.role === "user" ? uiPalette.accent : uiPalette.assistant}>
              {formatMessageLabel(message.role)}{" "}
            </Text>
            <Text color={uiPalette.text}>{message.content}</Text>
          </Text>
        ))}
        {streamingText ? (
          <Text>
            <Text color={uiPalette.assistant}>{formatMessageLabel("assistant")} </Text>
            <Text color={uiPalette.text}>{streamingText}</Text>
          </Text>
        ) : null}
      </Box>
      <Text color={uiPalette.muted}>{statusLine}</Text>
      {pendingApproval ? (
        <Box flexDirection="column">
          <Text color={uiPalette.accent}>
            {pendingApproval.toolName} 需要确认 [{pendingApproval.safetyLevel}]
          </Text>
          <Text color={uiPalette.muted}>{pendingApproval.reason}</Text>
          <Text color={uiPalette.muted}>{formatApprovalArguments(pendingApproval.arguments)}</Text>
        </Box>
      ) : null}
      <Text color={uiPalette.border}>{inputBorder}</Text>
      <Text color={status.kind === "error" ? uiPalette.error : uiPalette.accent}>{status.message}</Text>
      <Box flexDirection="row" flexWrap="wrap">
        <Text color={uiPalette.input}>{isBusy ? "…" : "❯"} </Text>
        <TextInput value={input} onChange={setInput} onSubmit={handleSubmit} focus={!isBusy} />
      </Box>
      <Text color={uiPalette.border}>{inputBorder}</Text>
    </Box>
  );
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatApprovalArguments(args: Record<string, unknown>): string {
  const preview = JSON.stringify(args);
  return preview.length > 160 ? `${preview.slice(0, 160)}...` : preview;
}
