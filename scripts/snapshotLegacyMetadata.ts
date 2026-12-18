import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const projectRoot = process.cwd();
const sourceApplicationRoot = "/Users/example/Desktop/MIGRATION MAY2026/Core Projects/SLM/slm_client";
const snapshotRoot = path.join(projectRoot, "runtime", "production-metadata-snapshot");
const authorizedFiles = ["slm_faiss_meta.json", "slm_metadata.json", "slm_state.json"];

function sha256File(filePath: string): string {
  const hash = crypto.createHash("sha256");
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest("hex");
}

fs.mkdirSync(snapshotRoot, { recursive: true });

const createdAt = new Date().toISOString();
const manifest = {
  snapshotVersion: "1.0",
  createdAt,
  sourceApplicationRoot,
  files: [] as Array<{
    name: string;
    sourcePath: string;
    snapshotPath: string;
    sizeBytes: number;
    sha256: string;
  }>
};

for (const name of authorizedFiles) {
  const sourcePath = path.join(sourceApplicationRoot, name);
  const snapshotPath = path.join(snapshotRoot, name);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Authorized metadata source is missing: ${name}`);
  }
  const sizeBytes = fs.statSync(sourcePath).size;
  const sourceSha = sha256File(sourcePath);
  fs.copyFileSync(sourcePath, snapshotPath);
  const snapshotSha = sha256File(snapshotPath);
  if (sourceSha !== snapshotSha) {
    throw new Error(`Checksum mismatch after copying ${name}`);
  }
  manifest.files.push({
    name,
    sourcePath,
    snapshotPath: path.relative(projectRoot, snapshotPath),
    sizeBytes,
    sha256: sourceSha
  });
}

fs.writeFileSync(path.join(snapshotRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
