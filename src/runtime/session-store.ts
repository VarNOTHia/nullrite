import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  AppendMessageInput,
  AppendSessionEventInput,
  ChatMessage,
  NewSessionInput,
  ReasoningEffort,
  SecurityMode,
  Session,
  SessionEvent,
  SessionSecurityPolicy,
  SessionSummary
} from "./types.js";
import { createRuntimeEvent } from "./runtime-events.js";

export class FileSessionStore {
  constructor(private readonly rootDir: string) {}

  async createSession(input: NewSessionInput): Promise<Session> {
    const now = new Date().toISOString();
    const session: Session = {
      id: crypto.randomUUID(),
      title: "New Session",
      createdAt: now,
      updatedAt: now,
      modelName: input.modelName,
      reasoningEffort: input.reasoningEffort,
      securityMode: input.securityMode ?? "strict",
      messages: [],
      events: []
    };
    await this.writeSession(session);
    return session;
  }

  async getSession(id: string): Promise<Session> {
    assertSessionId(id);
    const raw = await readFile(this.sessionPath(id), "utf8");
    return normalizeSession(JSON.parse(raw) as Session);
  }

  async listSessions(): Promise<SessionSummary[]> {
    await mkdir(this.rootDir, { recursive: true });
    const entries = await readdir(this.rootDir, { withFileTypes: true });
    const sessions: SessionSummary[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      try {
        const session = await this.getSession(entry.name);
        sessions.push(toSummary(session));
      } catch {
        continue;
      }
    }

    return sessions.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async appendMessage(id: string, input: AppendMessageInput): Promise<ChatMessage> {
    const session = await this.getSession(id);
    const now = new Date().toISOString();
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      role: input.role,
      content: input.content,
      createdAt: now,
      modelName: input.modelName,
      reasoningEffort: input.reasoningEffort
    };

    session.messages.push(message);
    session.updatedAt = now;
    if (session.title === "New Session" && input.role === "user" && input.content.trim()) {
      session.title = input.content.trim().slice(0, 40);
    }
    await this.writeSession(session);
    return message;
  }

  async appendEvent(id: string, input: AppendSessionEventInput): Promise<SessionEvent> {
    const session = await this.getSession(id);
    const now = new Date().toISOString();
    const event = createRuntimeEvent(id, input);

    session.events ??= [];
    session.events.push(event);
    session.updatedAt = now;
    await this.writeSession(session);
    return event;
  }

  async updateSessionSettings(
    id: string,
    input: { modelName: string; reasoningEffort?: ReasoningEffort }
  ): Promise<Session> {
    const session = await this.getSession(id);
    session.modelName = input.modelName;
    session.reasoningEffort = input.reasoningEffort;
    session.updatedAt = new Date().toISOString();
    await this.writeSession(session);
    return session;
  }

  async updateSessionSecurityMode(id: string, securityMode: SecurityMode): Promise<Session> {
    const session = await this.getSession(id);
    session.securityMode = securityMode;
    session.updatedAt = new Date().toISOString();
    await this.writeSession(session);
    return session;
  }

  async trustToolCall(id: string, input: { toolName: string; target: string }): Promise<Session> {
    const session = await this.updateSessionSecurityMode(id, "original");
    const policy = await this.readSessionSecurityPolicy(id);
    const exists = policy.trustedTools.some(
      (rule) => rule.toolName === input.toolName && rule.target === input.target
    );
    if (!exists) {
      policy.trustedTools.push({ toolName: input.toolName, target: input.target });
    }
    await this.writeSessionSecurityPolicy(id, policy);
    return session;
  }

  async readSessionSecurityPolicy(id: string): Promise<SessionSecurityPolicy> {
    assertSessionId(id);
    try {
      const raw = await readFile(this.securityPolicyPath(id), "utf8");
      const parsed = JSON.parse(raw) as Partial<SessionSecurityPolicy>;
      return {
        trustedTools: Array.isArray(parsed.trustedTools)
          ? parsed.trustedTools.filter(isTrustedToolRule)
          : []
      };
    } catch {
      return { trustedTools: [] };
    }
  }

  async ensureSessionSecurityPolicy(id: string): Promise<string> {
    assertSessionId(id);
    const policy = await this.readSessionSecurityPolicy(id);
    await this.writeSessionSecurityPolicy(id, policy);
    return this.securityPolicyPath(id);
  }

  securityPolicyPath(id: string): string {
    assertSessionId(id);
    return join(this.sessionDir(id), "security-policy.json");
  }

  async writeSession(session: Session): Promise<void> {
    const sessionDir = this.sessionDir(session.id);
    await mkdir(sessionDir, { recursive: true });
    await writeFile(this.sessionPath(session.id), `${JSON.stringify(session, null, 2)}\n`, "utf8");
  }

  private sessionDir(id: string): string {
    assertSessionId(id);
    return join(this.rootDir, id);
  }

  private sessionPath(id: string): string {
    return join(this.sessionDir(id), "session.json");
  }

  private async writeSessionSecurityPolicy(id: string, policy: SessionSecurityPolicy): Promise<void> {
    await mkdir(this.sessionDir(id), { recursive: true });
    await writeFile(this.securityPolicyPath(id), `${JSON.stringify(policy, null, 2)}\n`, "utf8");
  }
}

function isTrustedToolRule(value: unknown): value is { toolName: string; target: string } {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    typeof (value as { toolName?: unknown }).toolName === "string" &&
    typeof (value as { target?: unknown }).target === "string"
  );
}

function toSummary(session: Session): SessionSummary {
  const normalized = normalizeSession(session);
  return {
    id: normalized.id,
    title: normalized.title,
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt,
    messageCount: normalized.messages.length,
    modelName: normalized.modelName,
    reasoningEffort: normalized.reasoningEffort,
    securityMode: normalized.securityMode
  };
}

function normalizeSession(session: Session): Session {
  return {
    ...session,
    securityMode: session.securityMode ?? "strict",
    events: (session.events ?? [])
      .map((event) => normalizeRuntimeEvent(session.id, event))
      .filter((event): event is SessionEvent => Boolean(event))
  };
}

function normalizeRuntimeEvent(sessionId: string, event: unknown): SessionEvent | undefined {
  if (!event || typeof event !== "object") {
    return undefined;
  }
  const raw = event as Partial<SessionEvent>;
  const rawType = typeof (event as { type?: unknown }).type === "string"
    ? (event as { type: string }).type
    : undefined;
  const base = {
    id: typeof raw.id === "string" ? raw.id : crypto.randomUUID(),
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    sessionId: typeof raw.sessionId === "string" ? raw.sessionId : sessionId,
    toolCallId: raw.toolCallId,
    toolName: raw.toolName,
    safetyLevel: raw.safetyLevel,
    permissionAction: raw.permissionAction,
    reason: raw.reason,
    summary: raw.summary
  };

  if (typeof raw.scope === "string" && typeof raw.visibility === "string" && isRuntimeEventType(rawType)) {
    return {
      ...raw,
      ...base,
      type: rawType,
      scope: raw.scope,
      visibility: raw.visibility
    };
  }

  switch (rawType) {
    case "tool_call_requested":
      return {
        ...base,
        type: "model.tool_call.requested",
        scope: "model",
        visibility: "audit"
      };
    case "permission_decided":
      return {
        ...base,
        type: "permission.decision.made",
        scope: "permission",
        visibility: "audit"
      };
    case "tool_call_started":
      return {
        ...base,
        type: "tool.call.started",
        scope: "tool",
        visibility: "audit"
      };
    case "tool_call_finished":
      return {
        ...base,
        type: "tool.call.completed",
        scope: "tool",
        visibility: "audit"
      };
    case "tool_call_failed":
      return {
        ...base,
        type: "tool.call.failed",
        scope: "tool",
        visibility: "audit"
      };
    default:
      return undefined;
  }
}

function isRuntimeEventType(type: unknown): type is SessionEvent["type"] {
  return (
    type === "session.message.appended" ||
    type === "model.request.started" ||
    type === "model.message.completed" ||
    type === "model.text.delta" ||
    type === "model.tool_call.requested" ||
    type === "permission.decision.made" ||
    type === "tool.status.changed" ||
    type === "tool.call.started" ||
    type === "tool.call.completed" ||
    type === "tool.call.failed" ||
    type === "tool.observation.created" ||
    type === "agent.loop.status"
  );
}

function assertSessionId(id: string): void {
  if (!/^[0-9a-zA-Z_-]+$/.test(id)) {
    throw new Error(`Invalid session id: ${id}`);
  }
}
