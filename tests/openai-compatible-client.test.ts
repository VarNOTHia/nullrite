import { describe, expect, test } from "vitest";
import { OpenAICompatibleClient } from "../src/runtime/openai-compatible-client.js";
import type { ModelConfig } from "../src/runtime/types.js";

const model: ModelConfig = {
  name: "reasoner",
  displayName: "Reasoner",
  apiModel: "deepseek-reasoner",
  baseUrl: "https://example.test/v1",
  apiKeyEnv: "DEEPSEEK_API_KEY",
  apiKey: "test-key",
  supportsReasoningEffort: true,
  reasoningEfforts: ["low", "medium", "high"],
  defaultReasoningEffort: "medium"
};

describe("OpenAICompatibleClient", () => {
  test("sends chat completions stream request and yields delta text events", async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      requests.push({
        url: String(input),
        body: JSON.parse(String(init?.body))
      });
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              [
                'data: {"choices":[{"delta":{"content":"你"}}]}',
                "",
                'data: {"choices":[{"delta":{"content":"好"}}]}',
                "",
                "data: [DONE]",
                ""
              ].join("\n")
            )
          );
          controller.close();
        }
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" }
      });
    };
    const client = new OpenAICompatibleClient({ fetchImpl });

    const events = [];
    for await (const event of client.streamChat({
      model,
      messages: [{ role: "user", content: "hi" }],
      reasoningEffort: "high"
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: "content_delta", content: "你" },
      { type: "content_delta", content: "好" },
      { type: "assistant_message", message: { role: "assistant", content: "你好", toolCalls: [] } }
    ]);
    expect(requests[0]?.url).toBe("https://example.test/v1/chat/completions");
    expect(requests[0]?.body).toMatchObject({
      model: "deepseek-reasoner",
      stream: true,
      reasoning_effort: "high"
    });
  });

  test("does not send reasoning_effort when model does not support it", async () => {
    const requests: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      requests.push(JSON.parse(String(init?.body)));
      return new Response("data: [DONE]\n\n", {
        status: 200,
        headers: { "content-type": "text/event-stream" }
      });
    };
    const client = new OpenAICompatibleClient({ fetchImpl });

    for await (const _event of client.streamChat({
      model: { ...model, supportsReasoningEffort: false },
      messages: [{ role: "user", content: "hi" }],
      reasoningEffort: "high"
    })) {
      // Drain the stream.
    }

    expect(requests[0]).not.toHaveProperty("reasoning_effort");
  });

  test("sends tool schemas and reconstructs streamed tool calls", async () => {
    const requests: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      requests.push(JSON.parse(String(init?.body)));
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              [
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"list_files","arguments":"{\\"path\\""}}]}}]}',
                "",
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":\\"src\\"}"}}]}}]}',
                "",
                'data: {"choices":[{"finish_reason":"tool_calls","delta":{}}]}',
                "",
                "data: [DONE]",
                ""
              ].join("\n")
            )
          );
          controller.close();
        }
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" }
      });
    };
    const client = new OpenAICompatibleClient({ fetchImpl });

    const events = [];
    for await (const event of client.streamChat({
      model,
      messages: [{ role: "user", content: "list src" }],
      tools: [
        {
          type: "function",
          function: {
            name: "list_files",
            description: "List files",
            parameters: { type: "object", properties: { path: { type: "string" } } }
          }
        }
      ]
    })) {
      events.push(event);
    }

    expect(requests[0]?.tools).toEqual([
      expect.objectContaining({
        type: "function",
        function: expect.objectContaining({ name: "list_files" })
      })
    ]);
    expect(events).toEqual([
      {
        type: "assistant_message",
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              id: "call_1",
              name: "list_files",
              arguments: { path: "src" }
            }
          ]
        }
      }
    ]);
  });

  test("merges no-index tool call continuation chunks into the active call", async () => {
    const fetchImpl: typeof fetch = async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              [
                'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"path\\""}}]}}]}',
                "",
                'data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":":\\"src/index.tsx\\"}"}}]}}]}',
                "",
                "data: [DONE]",
                ""
              ].join("\n")
            )
          );
          controller.close();
        }
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" }
      });
    };
    const client = new OpenAICompatibleClient({ fetchImpl });

    const events = [];
    for await (const event of client.streamChat({
      model,
      messages: [{ role: "user", content: "read file" }]
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      {
        type: "assistant_message",
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              id: "call_1",
              name: "read_file",
              arguments: { path: "src/index.tsx" }
            }
          ]
        }
      }
    ]);
  });
});
