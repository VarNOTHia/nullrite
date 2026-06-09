import { basename } from "node:path";
import type { PermissionDecision, ToolDefinition } from "../types.js";
import { isSensitiveWorkspacePath, resolveExistingWorkspacePath } from "./workspace-paths.js";

interface PermissionEngineOptions {
  workspaceRoot: string;
}

export class PermissionEngine {
  constructor(private readonly options: PermissionEngineOptions) {}

  decide(tool: ToolDefinition, args: Record<string, unknown>): PermissionDecision {
    switch (tool.name) {
      case "list_files":
      case "read_file":
      case "search_files":
        return this.decideFileTool(tool.name, args);
      case "command_eval":
        return this.decideCommand(args);
      default:
        return {
          action: tool.safetyLevel === "S0" ? "allow" : "ask",
          safetyLevel: tool.safetyLevel,
          reason: `Default decision for ${tool.name}`
        };
    }
  }

  private decideFileTool(toolName: string, args: Record<string, unknown>): PermissionDecision {
    const path = typeof args.path === "string" ? args.path : ".";
    try {
      const resolved = resolveExistingWorkspacePath(this.options.workspaceRoot, path);
      if (toolName === "read_file" && isSensitiveWorkspacePath(resolved.relativePath)) {
        return {
          action: "deny",
          safetyLevel: "S1",
          reason: `Sensitive file is not readable by default: ${basename(resolved.relativePath)}`
        };
      }
      return {
        action: "allow",
        safetyLevel: "S0",
        reason: "Workspace read-only operation"
      };
    } catch (error) {
      return {
        action: "deny",
        safetyLevel: "S1",
        reason: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private decideCommand(args: Record<string, unknown>): PermissionDecision {
    if (args.shell === true) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: "command_eval.shell=true is disabled in Sprint 2"
      };
    }

    const command = typeof args.command === "string" ? args.command.trim() : "";
    const commandArgs = normalizeStringArray(args.args);
    if (!command) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: "command_eval.command is required"
      };
    }

    if (typeof args.cwd === "string") {
      try {
        resolveExistingWorkspacePath(this.options.workspaceRoot, args.cwd);
      } catch (error) {
        return {
          action: "deny",
          safetyLevel: "S1",
          reason: error instanceof Error ? error.message : String(error)
        };
      }
    }

    if (isDangerousCommand(command, commandArgs)) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: `Command is too risky for Sprint 2: ${command}`
      };
    }

    if (isAllowedReadOnlyCommand(command, commandArgs)) {
      return {
        action: "allow",
        safetyLevel: "S2",
        reason: "Exact read-only command is allowed"
      };
    }

    return {
      action: "ask",
      safetyLevel: "S3",
      reason: "Command may execute code or change local state"
    };
  }
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function isAllowedReadOnlyCommand(command: string, args: string[]): boolean {
  if (command === "pwd" && args.length === 0) {
    return true;
  }
  if (command === "git" && args.join(" ") === "status --short") {
    return true;
  }
  if (command === "git" && args.join(" ") === "diff --stat") {
    return true;
  }
  return false;
}

function isDangerousCommand(command: string, args: string[]): boolean {
  const executable = basename(command);
  const shellExecutables = new Set(["sh", "bash", "zsh", "fish", "pwsh", "powershell", "cmd", "env"]);
  if (shellExecutables.has(executable)) {
    return true;
  }

  const dangerousCommands = new Set([
    "rm",
    "sudo",
    "su",
    "chmod",
    "chown",
    "dd",
    "mkfs",
    "shutdown",
    "reboot"
  ]);
  if (dangerousCommands.has(command)) {
    return true;
  }
  if (command === "git" && args[0] === "reset" && args.includes("--hard")) {
    return true;
  }
  return false;
}
