import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { PermissionEngine } from "../src/runtime/tools/permission-engine.js";
import { createDefaultToolRegistry } from "../src/runtime/tools/default-tools.js";

describe("default tools", () => {
  test("registers the first sprint 2 tools with short progress labels", () => {
    const registry = createDefaultToolRegistry({ workspaceRoot: process.cwd() });

    expect(registry.list().map((tool) => [tool.name, tool.progressText])).toEqual([
      ["list_files", "listing_files..."],
      ["read_file", "reading_file..."],
      ["search_files", "searching_files..."],
      ["command_eval", "running_command..."]
    ]);
  });

  test("runs read-only file tools inside the workspace", async () => {
    const workspaceRoot = join(process.cwd(), ".tmp", crypto.randomUUID(), "workspace");
    await mkdir(join(workspaceRoot, "src"), { recursive: true });
    await writeFile(join(workspaceRoot, "src", "hello.ts"), "one\nneedle\nthree\n", "utf8");

    const registry = createDefaultToolRegistry({ workspaceRoot });
    const listResult = await registry.get("list_files").execute({ path: "src" });
    const readResult = await registry
      .get("read_file")
      .execute({ path: "src/hello.ts", startLine: 2, endLine: 2 });
    const searchResult = await registry
      .get("search_files")
      .execute({ query: "needle", path: "src", maxResults: 5 });

    expect(JSON.parse(listResult.content).entries).toEqual([
      expect.objectContaining({ path: "src/hello.ts", type: "file" })
    ]);
    expect(JSON.parse(readResult.content)).toMatchObject({
      path: "src/hello.ts",
      startLine: 2,
      endLine: 2,
      content: "needle"
    });
    expect(JSON.parse(searchResult.content).matches).toEqual([
      expect.objectContaining({ path: "src/hello.ts", line: 2, preview: "needle" })
    ]);
  });

  test("enforces conservative permission decisions for sensitive paths and commands", () => {
    const workspaceRoot = process.cwd();
    const registry = createDefaultToolRegistry({ workspaceRoot });
    const engine = new PermissionEngine({ workspaceRoot });

    expect(engine.decide(registry.get("read_file"), { path: ".env" })).toMatchObject({
      action: "deny",
      safetyLevel: "S1"
    });
    expect(
      engine.decide(registry.get("read_file"), { path: resolve(workspaceRoot, "..", "outside.ts") })
    ).toMatchObject({
      action: "deny",
      safetyLevel: "S1"
    });
    expect(engine.decide(registry.get("command_eval"), { command: "pwd" })).toMatchObject({
      action: "allow",
      safetyLevel: "S2"
    });
    expect(engine.decide(registry.get("command_eval"), { command: "bun", args: ["test"] })).toMatchObject({
      action: "ask",
      safetyLevel: "S3"
    });
    expect(engine.decide(registry.get("command_eval"), { command: "rm", args: ["-rf", "."] })).toMatchObject({
      action: "deny",
      safetyLevel: "S4"
    });
    expect(engine.decide(registry.get("command_eval"), { command: "ls", shell: true })).toMatchObject({
      action: "deny",
      safetyLevel: "S4"
    });
    expect(engine.decide(registry.get("command_eval"), { command: "bash", args: ["-lc", "pwd"] })).toMatchObject({
      action: "deny",
      safetyLevel: "S4"
    });
  });

  test("denies symlinks that escape the real workspace", async () => {
    const root = join(process.cwd(), ".tmp", crypto.randomUUID());
    const workspaceRoot = join(root, "workspace");
    const outsideRoot = join(root, "outside");
    await mkdir(workspaceRoot, { recursive: true });
    await mkdir(outsideRoot, { recursive: true });
    await writeFile(join(outsideRoot, "secret.txt"), "secret", "utf8");
    await symlink(join(outsideRoot, "secret.txt"), join(workspaceRoot, "safe-name.txt"));

    const registry = createDefaultToolRegistry({ workspaceRoot });
    const engine = new PermissionEngine({ workspaceRoot });

    expect(engine.decide(registry.get("read_file"), { path: "safe-name.txt" })).toMatchObject({
      action: "deny",
      safetyLevel: "S1"
    });
    await expect(registry.get("read_file").execute({ path: "safe-name.txt" })).rejects.toThrow(
      "outside workspace"
    );
  });
});
