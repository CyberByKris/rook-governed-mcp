import fs from "node:fs";
import path from "node:path";
import { PolicyError } from "./errors.js";

const deniedPrefixes = [
  "/RookVault/restricted",
  "/RookVault/quarantine",
  `${process.env.HOME ?? ""}/.ssh`,
  `${process.env.HOME ?? ""}/.aws`,
  `${process.env.HOME ?? ""}/Library/Keychains`,
  "/etc",
  "/var",
  "/private",
  "/Volumes/Samsung1TB"
].filter(Boolean);

function hasPathTraversal(input: string): boolean {
  return input.split(/[\\/]+/).includes("..");
}

function hasScheme(input: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(input);
}

function assertNoSymlinkSegments(candidate: string, root: string): void {
  const relative = path.relative(root, candidate);
  if (relative === "") return;
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    if (!fs.existsSync(current)) {
      throw new PolicyError("PATH_MISSING", "Resolved path does not exist");
    }
    if (fs.lstatSync(current).isSymbolicLink()) {
      throw new PolicyError("SYMLINK_DENIED", "Symbolic links are not allowed");
    }
  }
}

export function assertAllowedRoot(root: string): string {
  if (!path.isAbsolute(root)) {
    throw new PolicyError("ROOT_NOT_ABSOLUTE", "Configured root must be absolute");
  }
  if (!fs.existsSync(root)) {
    throw new PolicyError("ROOT_MISSING", "Configured root does not exist");
  }
  if (fs.lstatSync(root).isSymbolicLink()) {
    throw new PolicyError("ROOT_SYMLINK_DENIED", "Configured root cannot be a symbolic link");
  }
  const realRoot = fs.realpathSync(root);
  for (const denied of deniedPrefixes) {
    if (realRoot === denied || realRoot.startsWith(`${denied}${path.sep}`)) {
      throw new PolicyError("ROOT_DENIED", "Configured root is denied");
    }
  }
  return realRoot;
}

export function resolveApprovedPath(roots: string[], relativePath: string): string {
  if (!relativePath || relativePath.includes("\0")) {
    throw new PolicyError("PATH_INVALID", "Path is invalid");
  }
  if (path.isAbsolute(relativePath) || hasScheme(relativePath) || hasPathTraversal(relativePath)) {
    throw new PolicyError("PATH_DENIED", "Only metadata-controlled relative paths are allowed");
  }

  const normalizedRelative = path.normalize(relativePath);
  for (const configuredRoot of roots) {
    const root = assertAllowedRoot(configuredRoot);
    const candidate = path.resolve(root, normalizedRelative);
    const realRoot = fs.realpathSync(root);
    if (!candidate.startsWith(`${realRoot}${path.sep}`) && candidate !== realRoot) {
      continue;
    }
    assertNoSymlinkSegments(candidate, realRoot);
    const realCandidate = fs.realpathSync(candidate);
    if (realCandidate === realRoot || realCandidate.startsWith(`${realRoot}${path.sep}`)) {
      return realCandidate;
    }
  }
  throw new PolicyError("PATH_OUTSIDE_ALLOWED_ROOT", "Path is outside configured allowed roots");
}
