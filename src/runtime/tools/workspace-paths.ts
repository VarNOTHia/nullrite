import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { LEGACY_STATE_DIR_NAME, STATE_DIR_NAME } from "../../brand.js";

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

export function resolveWritableWorkspacePath(workspaceRoot: string, targetPath: unknown): WorkspacePath {
  const lexicalPath = resolveWorkspacePath(workspaceRoot, targetPath);
  const realWorkspaceRoot = realpathSync(workspaceRoot);
  const realParent = realpathSync(nearestExistingAncestor(dirname(lexicalPath.absolutePath)));
  const parentRelativePath = relative(realWorkspaceRoot, realParent);

  if (parentRelativePath.startsWith("..") || isAbsolute(parentRelativePath)) {
    throw new Error(`Path is outside workspace: ${String(targetPath)}`);
  }

  return {
    absolutePath: lexicalPath.absolutePath,
    relativePath: lexicalPath.relativePath
  };
}

function nearestExistingAncestor(path: string): string {
  let current = resolve(path);
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      return parent;
    }
    current = parent;
  }
  return current;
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

export function isProtectedMutationPath(path: string): boolean {
  if (isSensitiveWorkspacePath(path)) {
    return true;
  }
  const normalized = path.split(sep).join("/");
  return normalized === ".git" || normalized.startsWith(".git/");
}

export function looksLikeSystemPath(path: string): boolean {
  const normalized = resolve(path);
  return (
    normalized === "/" ||
    normalized === "/etc" ||
    normalized.startsWith("/etc/") ||
    normalized === "/System" ||
    normalized.startsWith("/System/") ||
    normalized === "/usr" ||
    normalized.startsWith("/usr/") ||
    normalized === "/bin" ||
    normalized.startsWith("/bin/") ||
    normalized === "/sbin" ||
    normalized.startsWith("/sbin/") ||
    normalized === "/Library" ||
    normalized.startsWith("/Library/")
  );
}

export function shouldSkipDirectory(name: string): boolean {
  return (
    name === "node_modules" ||
    name === ".git" ||
    name === STATE_DIR_NAME ||
    name === LEGACY_STATE_DIR_NAME ||
    name === ".tmp"
  );
}
