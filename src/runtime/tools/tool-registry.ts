import type { ModelToolSchema, ToolDefinition } from "../types.js";

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  constructor(definitions: ToolDefinition[] = []) {
    for (const definition of definitions) {
      this.register(definition);
    }
  }

  register(definition: ToolDefinition): void {
    if (this.tools.has(definition.name)) {
      throw new Error(`Tool is already registered: ${definition.name}`);
    }
    this.tools.set(definition.name, definition);
  }

  get(name: string): ToolDefinition {
    const definition = this.tools.get(name);
    if (!definition) {
      throw new Error(`Tool is not registered: ${name}`);
    }
    return definition;
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  toModelToolSchemas(): ModelToolSchema[] {
    return this.list().map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters
      }
    }));
  }
}
