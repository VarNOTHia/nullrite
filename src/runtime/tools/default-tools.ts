import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { basename, join } from "node:path";
import { STATE_DIR_NAME } from "../../brand.js";
import type { ToolDefinition, ToolExecutionResult } from "../types.js";
import { ToolRegistry } from "./tool-registry.js";
import {
  isSensitiveWorkspacePath,
  resolveExistingWorkspacePath,
  resolveWritableWorkspacePath,
  resolveWorkspacePath,
  shouldSkipDirectory
} from "./workspace-paths.js";

interface DefaultToolOptions {
  workspaceRoot: string;
  trashRoot?: string;
}

interface FileEntry {
  path: string;
  type: "file" | "directory" | "other";
}

export function createDefaultToolRegistry(options: DefaultToolOptions): ToolRegistry {
  const trashRoot = options.trashRoot ?? join(options.workspaceRoot, STATE_DIR_NAME, "trash");
  return new ToolRegistry([
    createListFilesTool(options.workspaceRoot),
    createReadFileTool(options.workspaceRoot),
    createSearchFilesTool(options.workspaceRoot),
    createWriteFileTool(options.workspaceRoot),
    createEditFileTool(options.workspaceRoot),
    createDeletePathTool(options.workspaceRoot, trashRoot),
    createCommandEvalTool(options.workspaceRoot)
  ]);
}

function createListFilesTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "list_files",
    description: "List files and directories inside the current workspace.",
    safetyLevel: "S0",
    progressText: "listing_files...",
    resultVisibility: "hidden",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Workspace-relative directory or file path." },
        pattern: { type: "string", description: "Optional wildcard pattern matched against paths." },
        recursive: { type: "boolean", description: "Whether to walk subdirectories." },
        maxResults: { type: "number", description: "Maximum entries to return." }
      },
      additionalProperties: false
    },
    execute: async (args) => {
      const resolved = resolveExistingWorkspacePath(workspaceRoot, args.path);
      const recursive = args.recursive === true;
      const pattern = typeof args.pattern === "string" ? args.pattern : undefined;
      const maxResults = clampNumber(args.maxResults, 100, 1, 500);
      const entries = await listEntries(resolved.absolutePath, workspaceRoot, recursive, maxResults, pattern);
      return jsonResult({ path: resolved.relativePath, entries, truncated: entries.length >= maxResults });
    }
  };
}

function createReadFileTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "read_file",
    description: "Read a normal text file inside the current workspace. Supports 1-based line ranges.",
    safetyLevel: "S0",
    progressText: "reading_file...",
    resultVisibility: "hidden",
    parameters: {
      type: "object",
      required: ["path"],
      properties: {
        path: { type: "string", description: "Workspace-relative file path." },
        startLine: { type: "number", description: "1-based start line." },
        endLine: { type: "number", description: "1-based end line." }
      },
      additionalProperties: false
    },
    execute: async (args) => {
      const resolved = resolveReadableFilePath(workspaceRoot, args.path);
      const raw = await readFile(resolved.absolutePath, "utf8");
      const lines = raw.split(/\r?\n/);
      const requestedStart = clampNumber(args.startLine, 1, 1, Math.max(lines.length, 1));
      const requestedEnd = clampNumber(args.endLine, Math.min(lines.length, requestedStart + 399), requestedStart, lines.length);
      const selected = lines.slice(requestedStart - 1, requestedEnd).join("\n");
      return jsonResult({
        path: resolved.relativePath,
        startLine: requestedStart,
        endLine: requestedEnd,
        content: selected
      });
    }
  };
}

function createSearchFilesTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "search_files",
    description: "Search text content inside workspace files and return compact line matches.",
    safetyLevel: "S0",
    progressText: "searching_files...",
    resultVisibility: "hidden",
    parameters: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", description: "Literal text to search for." },
        path: { type: "string", description: "Workspace-relative directory or file path." },
        maxResults: { type: "number", description: "Maximum matches to return." },
        includePattern: { type: "string", description: "Optional wildcard pattern matched against paths." }
      },
      additionalProperties: false
    },
    execute: async (args) => {
      const query = typeof args.query === "string" ? args.query : "";
      if (!query) {
        throw new Error("search_files.query is required");
      }
      const resolved = resolveExistingWorkspacePath(workspaceRoot, args.path);
      const maxResults = clampNumber(args.maxResults, 20, 1, 100);
      const includePattern = typeof args.includePattern === "string" ? args.includePattern : undefined;
      const files = await collectFiles(resolved.absolutePath, workspaceRoot, includePattern);
      const matches = [];

      for (const file of files) {
        if (matches.length >= maxResults) {
          break;
        }
        if (isSensitiveWorkspacePath(file.path)) {
          continue;
        }
        const fileStat = await stat(file.absolutePath);
        if (fileStat.size > 1024 * 1024) {
          continue;
        }
        let raw = "";
        try {
          raw = await readFile(file.absolutePath, "utf8");
        } catch {
          continue;
        }
        const lines = raw.split(/\r?\n/);
        for (let index = 0; index < lines.length && matches.length < maxResults; index += 1) {
          const line = lines[index] ?? "";
          if (line.includes(query)) {
            matches.push({
              path: file.path,
              line: index + 1,
              preview: line.trim().slice(0, 240)
            });
          }
        }
      }

      return jsonResult({ query, matches, truncated: matches.length >= maxResults });
    }
  };
}

function createCommandEvalTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "command_eval",
    description: "Run a structured command in the workspace. Shell mode is disabled in Sprint 2.",
    safetyLevel: "S3",
    progressText: "running_command...",
    resultVisibility: "hidden",
    parameters: {
      type: "object",
      required: ["command"],
      properties: {
        command: { type: "string", description: "Executable name, without shell syntax." },
        args: { type: "array", items: { type: "string" }, description: "Command arguments." },
        cwd: { type: "string", description: "Workspace-relative working directory." },
        timeoutMs: { type: "number", description: "Execution timeout in milliseconds." },
        shell: { type: "boolean", description: "Must be false in Sprint 2." }
      },
      additionalProperties: false
    },
    execute: async (args) => {
      if (args.shell === true) {
        throw new Error("command_eval.shell=true is disabled in Sprint 2");
      }
      const command = readRequiredString(args.command, "command_eval.command");
      const commandArgs = Array.isArray(args.args)
        ? args.args.filter((item): item is string => typeof item === "string")
        : [];
      const cwd = resolveExistingWorkspacePath(workspaceRoot, args.cwd).absolutePath;
      const timeoutMs = clampNumber(args.timeoutMs, 10_000, 500, 30_000);
      return runCommand({ command, args: commandArgs, cwd, timeoutMs });
    }
  };
}

function createWriteFileTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "write_file",
    description: "Create or replace a text file inside the current workspace.",
    safetyLevel: "S3",
    progressText: "writing_file...",
    resultVisibility: "hidden",
    parameters: {
      type: "object",
      required: ["path", "content"],
      properties: {
        path: { type: "string", description: "Workspace-relative file path." },
        content: { type: "string", description: "Complete file content to write." }
      },
      additionalProperties: false
    },
    execute: async (args) => {
      const target = resolveWritableWorkspacePath(workspaceRoot, args.path);
      const content = typeof args.content === "string" ? args.content : "";
      await mkdir(join(target.absolutePath, ".."), { recursive: true });
      await writeFile(target.absolutePath, content, "utf8");
      return jsonResult({
        path: target.relativePath,
        bytes: Buffer.byteLength(content, "utf8")
      });
    }
  };
}

function createEditFileTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "edit_file",
    description: "Replace exact text in a workspace file. Use an empty newString to delete matching content.",
    safetyLevel: "S3",
    progressText: "editing_file...",
    resultVisibility: "hidden",
    parameters: {
      type: "object",
      required: ["path", "oldString", "newString"],
      properties: {
        path: { type: "string", description: "Workspace-relative file path." },
        oldString: { type: "string", description: "Exact text to replace." },
        newString: { type: "string", description: "Replacement text. Empty string deletes content." },
        replaceAll: { type: "boolean", description: "Replace all occurrences instead of only the first." }
      },
      additionalProperties: false
    },
    execute: async (args) => {
      const target = resolveExistingWorkspacePath(workspaceRoot, args.path);
      const oldString = readRequiredString(args.oldString, "edit_file.oldString");
      const newString = typeof args.newString === "string" ? args.newString : "";
      const raw = await readFile(target.absolutePath, "utf8");
      if (!raw.includes(oldString)) {
        throw new Error("edit_file.oldString was not found");
      }
      const next = args.replaceAll === true ? raw.split(oldString).join(newString) : raw.replace(oldString, newString);
      const replacements =
        args.replaceAll === true ? raw.split(oldString).length - 1 : 1;
      await writeFile(target.absolutePath, next, "utf8");
      return jsonResult({
        path: target.relativePath,
        replacements,
        bytes: Buffer.byteLength(next, "utf8")
      });
    }
  };
}

function createDeletePathTool(workspaceRoot: string, trashRoot: string): ToolDefinition {
  return {
    name: "delete_path",
    description: "Move a workspace file or directory to the project trash instead of deleting it permanently.",
    safetyLevel: "S4",
    progressText: "moving_to_trash...",
    resultVisibility: "hidden",
    parameters: {
      type: "object",
      required: ["path"],
      properties: {
        path: { type: "string", description: "Workspace-relative file or directory path to move to trash." }
      },
      additionalProperties: false
    },
    execute: async (args) => {
      const target = resolveExistingWorkspacePath(workspaceRoot, args.path);
      await mkdir(trashRoot, { recursive: true });
      const trashPath = await uniqueTrashPath(trashRoot, basename(target.relativePath));
      await rename(target.absolutePath, trashPath);
      return jsonResult({
        path: target.relativePath,
        trashPath: resolveWorkspacePath(workspaceRoot, trashPath).relativePath
      });
    }
  };
}

async function listEntries(
  absolutePath: string,
  workspaceRoot: string,
  recursive: boolean,
  maxResults: number,
  pattern?: string
): Promise<FileEntry[]> {
  const targetStat = await stat(absolutePath);
  if (targetStat.isFile()) {
    const path = resolveWorkspacePath(workspaceRoot, absolutePath).relativePath;
    return matchesPattern(path, pattern) ? [{ path, type: "file" }] : [];
  }

  const entries: FileEntry[] = [];
  await walkDirectory(absolutePath, workspaceRoot, recursive, entries, maxResults, pattern);
  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

async function walkDirectory(
  absolutePath: string,
  workspaceRoot: string,
  recursive: boolean,
  entries: FileEntry[],
  maxResults: number,
  pattern?: string
): Promise<void> {
  if (entries.length >= maxResults) {
    return;
  }
  const dirents = await readdir(absolutePath, { withFileTypes: true });
  for (const dirent of dirents) {
    if (entries.length >= maxResults) {
      return;
    }
    if (dirent.isDirectory() && shouldSkipDirectory(dirent.name)) {
      continue;
    }
    const absoluteEntry = join(absolutePath, dirent.name);
    const relativeEntry = resolveWorkspacePath(workspaceRoot, absoluteEntry).relativePath;
    const type = dirent.isFile() ? "file" : dirent.isDirectory() ? "directory" : "other";
    if (matchesPattern(relativeEntry, pattern)) {
      entries.push({ path: relativeEntry, type });
    }
    if (recursive && dirent.isDirectory()) {
      await walkDirectory(absoluteEntry, workspaceRoot, recursive, entries, maxResults, pattern);
    }
  }
}

async function collectFiles(
  absolutePath: string,
  workspaceRoot: string,
  pattern?: string
): Promise<Array<{ path: string; absolutePath: string }>> {
  const targetStat = await stat(absolutePath);
  if (targetStat.isFile()) {
    const path = resolveWorkspacePath(workspaceRoot, absolutePath).relativePath;
    return matchesPattern(path, pattern) ? [{ path, absolutePath }] : [];
  }

  const files: Array<{ path: string; absolutePath: string }> = [];
  await collectFilesFromDirectory(absolutePath, workspaceRoot, files, pattern);
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

async function collectFilesFromDirectory(
  absolutePath: string,
  workspaceRoot: string,
  files: Array<{ path: string; absolutePath: string }>,
  pattern?: string
): Promise<void> {
  const dirents = await readdir(absolutePath, { withFileTypes: true });
  for (const dirent of dirents) {
    if (dirent.isDirectory() && shouldSkipDirectory(dirent.name)) {
      continue;
    }
    const absoluteEntry = join(absolutePath, dirent.name);
    const relativeEntry = resolveWorkspacePath(workspaceRoot, absoluteEntry).relativePath;
    if (dirent.isDirectory()) {
      await collectFilesFromDirectory(absoluteEntry, workspaceRoot, files, pattern);
    } else if (dirent.isFile() && matchesPattern(relativeEntry, pattern)) {
      files.push({ path: relativeEntry, absolutePath: absoluteEntry });
    }
  }
}

function resolveReadableFilePath(workspaceRoot: string, path: unknown) {
  const resolved = resolveExistingWorkspacePath(workspaceRoot, path);
  if (isSensitiveWorkspacePath(resolved.relativePath)) {
    throw new Error(`Sensitive file is not readable by default: ${basename(resolved.relativePath)}`);
  }
  return resolved;
}

function matchesPattern(path: string, pattern?: string): boolean {
  if (!pattern) {
    return true;
  }
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`).test(path) || path.includes(pattern);
}

function readRequiredString(value: unknown, fieldName: string): string {
  if (typeof value === "string" && value.trim()) {
    return value.trim();
  }
  throw new Error(`${fieldName} is required`);
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const numberValue = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(max, Math.max(min, numberValue));
}

function jsonResult(value: unknown): ToolExecutionResult {
  return {
    content: JSON.stringify(value, null, 2)
  };
}

function runCommand(input: {
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
}): Promise<ToolExecutionResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(input.command, input.args, {
      cwd: input.cwd,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Command timed out after ${input.timeoutMs}ms`));
    }, input.timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout = truncateOutput(stdout + String(chunk));
    });
    child.stderr.on("data", (chunk) => {
      stderr = truncateOutput(stderr + String(chunk));
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      resolve(
        jsonResult({
          command: [input.command, ...input.args].join(" "),
          exitCode,
          signal,
          stdout,
          stderr
        })
      );
    });
  });
}

function truncateOutput(value: string): string {
  return value.length > 20_000 ? `${value.slice(0, 20_000)}\n[truncated]` : value;
}

async function uniqueTrashPath(trashRoot: string, name: string): Promise<string> {
  const safeName = name || "workspace-root";
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
    const candidate = join(trashRoot, `${suffix}-${safeName}`);
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
  throw new Error("Failed to allocate trash path");
}
