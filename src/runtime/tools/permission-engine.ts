import { basename } from "node:path";
import type { PermissionDecision, SecurityMode, ToolDefinition } from "../types.js";
import {
  isProtectedMutationPath,
  isSensitiveWorkspacePath,
  looksLikeSystemPath,
  resolveExistingWorkspacePath,
  resolveWorkspacePath,
  resolveWritableWorkspacePath
} from "./workspace-paths.js";

interface PermissionEngineOptions {
  workspaceRoot: string;
}

export class PermissionEngine {
  constructor(private readonly options: PermissionEngineOptions) {}

  decide(tool: ToolDefinition, args: Record<string, unknown>, securityMode: SecurityMode = "strict"): PermissionDecision {
    switch (tool.name) {
      case "list_files":
      case "read_file":
      case "search_files":
        return this.decideFileTool(tool.name, args);
      case "write_file":
      case "edit_file":
      case "delete_path":
        return this.decideMutationTool(tool.name, args, securityMode);
      case "command_eval":
        return this.decideCommand(args, securityMode);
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

  private decideMutationTool(
    toolName: string,
    args: Record<string, unknown>,
    securityMode: SecurityMode
  ): PermissionDecision {
    const path = typeof args.path === "string" ? args.path : "";
    if (!path) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: `${toolName}.path is required`
      };
    }
    if (looksLikeSystemPath(path)) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: `System path is outside the writable workspace: ${path}`
      };
    }

    try {
      const lexical = resolveWorkspacePath(this.options.workspaceRoot, path);
      if (isProtectedMutationPath(lexical.relativePath)) {
        return {
          action: "ask",
          safetyLevel: "S4",
          reason: `Protected target requires explicit review: ${lexical.relativePath}`
        };
      }
      const resolved =
        toolName === "write_file"
          ? resolveWritableWorkspacePath(this.options.workspaceRoot, path)
          : resolveExistingWorkspacePath(this.options.workspaceRoot, path);
      if (isProtectedMutationPath(resolved.relativePath)) {
        return {
          action: "ask",
          safetyLevel: "S4",
          reason: `Protected target requires explicit review: ${resolved.relativePath}`
        };
      }

      if (securityMode === "strict") {
        return {
          action: "ask",
          safetyLevel: toolName === "delete_path" ? "S4" : "S3",
          reason: `${toolName} modifies workspace content`
        };
      }
      if (securityMode === "balanced" && toolName === "delete_path") {
        return {
          action: "ask",
          safetyLevel: "S4",
          reason: "delete_path moves content to trash and requires review in balanced mode"
        };
      }
      return {
        action: "allow",
        safetyLevel: toolName === "delete_path" ? "S4" : "S3",
        reason: `${securityMode} mode allows ordinary workspace ${toolName}`
      };
    } catch (error) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private decideCommand(args: Record<string, unknown>, securityMode: SecurityMode): PermissionDecision {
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

    const mutationRedirect = commandMutationRedirect(command, commandArgs);
    if (mutationRedirect) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: mutationRedirect
      };
    }

    if (isDangerousCommand(command, commandArgs)) {
      return {
        action: "deny",
        safetyLevel: "S4",
        reason: `Command is too risky for Sprint 3: ${command}`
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
      action: securityMode === "trusted" ? "allow" : "ask",
      safetyLevel: "S3",
      reason:
        securityMode === "trusted"
          ? "trusted mode allows ordinary command_eval commands"
          : "Command may execute code or change local state"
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

function commandMutationRedirect(command: string, args: string[]): string | undefined {
  const executable = basename(command);
  if (["rm", "rmdir"].includes(executable)) {
    return "Use delete_path instead of command_eval for deletion.";
  }
  if (["touch", "tee", "truncate"].includes(executable)) {
    return "Use write_file instead of command_eval for file writes.";
  }
  if (["mv", "cp", "mkdir"].includes(executable)) {
    return "Use write_file or delete_path instead of command_eval for filesystem mutations.";
  }
  if (executable === "sed" && args.includes("-i")) {
    return "Use edit_file instead of command_eval for in-place edits.";
  }
  if (executable === "perl" && args.some((arg) => arg.startsWith("-p") && arg.includes("i"))) {
    return "Use edit_file instead of command_eval for in-place edits.";
  }
  if (executable === "git" && args[0] === "clean") {
    return "Use delete_path instead of command_eval for deletion.";
  }
  if (executable === "git" && args[0] === "checkout" && args.includes("--")) {
    return "Use edit_file or write_file instead of command_eval for file mutation.";
  }
  if (executable === "git" && args[0] === "reset" && args.includes("--hard")) {
    return "Use edit_file, write_file, or delete_path instead of command_eval for workspace mutation.";
  }
  return undefined;
}
