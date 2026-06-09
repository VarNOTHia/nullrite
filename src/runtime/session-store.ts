import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  AppendMessageInput,
  AppendSessionEventInput,
  ChatMessage,
  NewSessionInput,
  ReasoningEffort,
  Session,
  SessionEvent,
  SessionSummary
} from "./types.js";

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
      messages: [],
      events: []
    };
    await this.writeSession(session);
    return session;
  }

  async getSession(id: string): Promise<Session> {
    assertSessionId(id);
    const raw = await readFile(this.sessionPath(id), "utf8");
    return JSON.parse(raw) as Session;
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
    const event = {
      id: crypto.randomUUID(),
      createdAt: now,
      ...input
    };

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
}

function toSummary(session: Session): SessionSummary {
  return {
    id: session.id,
    title: session.title,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    messageCount: session.messages.length,
    modelName: session.modelName,
    reasoningEffort: session.reasoningEffort
  };
}

function assertSessionId(id: string): void {
  if (!/^[0-9a-zA-Z_-]+$/.test(id)) {
    throw new Error(`Invalid session id: ${id}`);
  }
}
