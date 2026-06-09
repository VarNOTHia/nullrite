import type {
  AssistantModelMessage,
  ModelConfig,
  ModelMessage,
  ModelStreamEvent,
  ModelToolSchema,
  ReasoningEffort,
  ToolCall
} from "./types.js";

interface StreamChatInput {
  model: ModelConfig;
  messages: ModelMessage[];
  reasoningEffort?: ReasoningEffort;
  tools?: ModelToolSchema[];
}

interface OpenAICompatibleClientOptions {
  fetchImpl?: typeof fetch;
}

interface ChatCompletionChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: ChatCompletionToolCallDelta[];
    };
    finish_reason?: string | null;
  }>;
}

interface ChatCompletionToolCallDelta {
  index?: number;
  id?: string;
  type?: "function";
  function?: {
    name?: string;
    arguments?: string;
  };
}

export class OpenAICompatibleClient {
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAICompatibleClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async *streamChat(input: StreamChatInput): AsyncGenerator<ModelStreamEvent> {
    if (!input.model.apiKey) {
      throw new Error(`Missing API key env: ${input.model.apiKeyEnv}`);
    }

    const body: Record<string, unknown> = {
      model: input.model.apiModel,
      messages: input.messages.map(serializeMessage),
      stream: true
    };
    if (input.tools && input.tools.length > 0) {
      body.tools = input.tools;
    }

    if (input.model.supportsReasoningEffort && input.reasoningEffort) {
      body.reasoning_effort = input.reasoningEffort;
    }

    const response = await this.fetchImpl(`${input.model.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.model.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Chat completions request failed: ${response.status} ${errorText}`);
    }
    if (!response.body) {
      throw new Error("Chat completions response body is empty");
    }

    let assistantContent = "";
    const toolCallParts = new Map<number, ToolCallAccumulator>();

    for await (const eventData of parseServerSentEvents(response.body)) {
      if (eventData === "[DONE]") {
        break;
      }
      const chunk = JSON.parse(eventData) as ChatCompletionChunk;
      const choice = chunk.choices?.[0];
      const content = choice?.delta?.content;
      if (content) {
        assistantContent += content;
        yield { type: "content_delta", content };
      }
      for (const toolCall of choice?.delta?.tool_calls ?? []) {
        mergeToolCallDelta(toolCallParts, toolCall);
      }
    }

    yield {
      type: "assistant_message",
      message: {
        role: "assistant",
        content: assistantContent,
        toolCalls: buildToolCalls(toolCallParts)
      }
    };
  }
}

interface ToolCallAccumulator {
  id?: string;
  name?: string;
  argumentsText: string;
}

function serializeMessage(message: ModelMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      tool_call_id: message.toolCallId,
      content: message.content
    };
  }
  if (message.role === "assistant") {
    const serialized: Record<string, unknown> = {
      role: "assistant",
      content: message.content
    };
    if (message.toolCalls && message.toolCalls.length > 0) {
      serialized.tool_calls = message.toolCalls.map((toolCall) => ({
        id: toolCall.id,
        type: "function",
        function: {
          name: toolCall.name,
          arguments: JSON.stringify(toolCall.arguments)
        }
      }));
    }
    return serialized;
  }
  return {
    role: message.role,
    content: message.content
  };
}

function mergeToolCallDelta(
  toolCallParts: Map<number, ToolCallAccumulator>,
  delta: ChatCompletionToolCallDelta
): void {
  const index = typeof delta.index === "number" ? delta.index : getActiveToolCallIndex(toolCallParts);
  const current = toolCallParts.get(index) ?? { argumentsText: "" };
  current.id = delta.id ?? current.id;
  current.name = delta.function?.name ?? current.name;
  current.argumentsText += delta.function?.arguments ?? "";
  toolCallParts.set(index, current);
}

function getActiveToolCallIndex(toolCallParts: Map<number, ToolCallAccumulator>): number {
  if (toolCallParts.size === 0) {
    return 0;
  }
  return Math.max(...toolCallParts.keys());
}

function buildToolCalls(toolCallParts: Map<number, ToolCallAccumulator>): ToolCall[] {
  return Array.from(toolCallParts.entries())
    .sort(([left], [right]) => left - right)
    .map(([_index, part], offset) => ({
      id: part.id ?? `tool_call_${offset}`,
      name: part.name ?? "",
      arguments: parseToolArguments(part.argumentsText)
    }))
    .filter((toolCall): toolCall is ToolCall => Boolean(toolCall.name));
}

function parseToolArguments(argumentsText: string): Record<string, unknown> {
  if (!argumentsText.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(argumentsText) as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return { raw: argumentsText };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function* parseServerSentEvents(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const data = extractDataLines(part);
      if (data) {
        yield data;
      }
    }
  }

  buffer += decoder.decode();
  const remaining = extractDataLines(buffer);
  if (remaining) {
    yield remaining;
  }
}

function extractDataLines(eventBlock: string): string | undefined {
  const lines = eventBlock
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trimStart());
  return lines.length > 0 ? lines.join("\n") : undefined;
}
