import { realpathSync } from "node:fs";
import { basename, extname, isAbsolute, relative, resolve } from "node:path";

const sensitiveBasenames = new Set([".env", "id_rsa", "id_ed25519"]);
const sensitiveExtensions = new Set([".pem", ".key"]);

export interface WorkspacePath {
  absolutePath: string;
  relativePath: string;
}

export function resolveWorkspacePath(workspaceRoot: string, targetPath: unknown = "."): WorkspacePath {
  const rawPath = typeof targetPath === "string" && targetPath.trim() ? targetPath.trim() : ".";
  const root = resolve(workspaceRoot);
  const absolutePath = isAbsolute(rawPath) ? resolve(rawPath) : resolve(root, rawPath);
  const relativePath = relative(root, absolutePath);

  if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
    throw new Error(`Path is outside workspace: ${rawPath}`);
  }

  return {
    absolutePath,
    relativePath: relativePath || "."
  };
}

export function resolveExistingWorkspacePath(workspaceRoot: string, targetPath: unknown = "."): WorkspacePath {
  const lexicalPath = resolveWorkspacePath(workspaceRoot, targetPath);
  const realWorkspaceRoot = realpathSync(workspaceRoot);
  const realAbsolutePath = realpathSync(lexicalPath.absolutePath);
  const realRelativePath = relative(realWorkspaceRoot, realAbsolutePath);

  if (realRelativePath.startsWith("..") || isAbsolute(realRelativePath)) {
    throw new Error(`Path is outside workspace: ${String(targetPath)}`);
  }

  return {
    absolutePath: realAbsolutePath,
    relativePath: realRelativePath || "."
  };
}

export function isSensitiveWorkspacePath(path: string): boolean {
  const name = basename(path);
  if (name === ".env.example") {
    return false;
  }
  if (sensitiveBasenames.has(name) || name.startsWith(".env.")) {
    return true;
  }
  return sensitiveExtensions.has(extname(name));
}

export function shouldSkipDirectory(name: string): boolean {
  return name === "node_modules" || name === ".git" || name === ".agent-runtime" || name === ".tmp";
}
