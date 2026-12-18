import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const projectRoot = process.cwd();
const nodeBin = path.join(projectRoot, ".runtime", "node-v24.14.0-darwin-arm64", "bin", "node");
const runRoot = path.join("/private/tmp", `rook-music-incremental-${Date.now()}`);
const sourceRoot = path.join(runRoot, "Music");
const outputBase = path.join(runRoot, "output", "music-archive");
const configDir = path.join(runRoot, "config");
const musicConfigPath = path.join(configDir, "music-config.json");
const appConfigPath = path.join(configDir, "app-config.json");

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

function runIndex(args: string[]) {
  const output = execFileSync(nodeBin, [path.join(projectRoot, "dist", "scripts", "indexMusicArchive.js"), ...args], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PATH: `${path.dirname(nodeBin)}:${process.env.PATH ?? ""}`,
      ROOK_MCP_CONFIG: appConfigPath
    },
    encoding: "utf8"
  });
  return JSON.parse(output) as Record<string, unknown>;
}

fs.mkdirSync(path.join(sourceRoot, "Lyrics"), { recursive: true });
fs.mkdirSync(path.join(sourceRoot, "Songs"), { recursive: true });
fs.mkdirSync(configDir, { recursive: true });
fs.writeFileSync(path.join(sourceRoot, "Lyrics", "Unchanged.txt"), "same text\n");
fs.writeFileSync(path.join(sourceRoot, "Lyrics", "Changed.txt"), "before\n");
fs.writeFileSync(path.join(sourceRoot, "Songs", "Missing.mp3"), "missing audio\n");

writeJson(musicConfigPath, {
  collection: {
    collection_id: "music-archive",
    display_name: "Synology Music Archive",
    classification: "internal",
    source_mode: "real",
    approved_root: sourceRoot,
    read_only: true
  },
  allowed_file_types: {
    documents_and_lyrics: [".txt", ".md", ".rtf", ".doc", ".docx", ".pdf", ".pages"],
    audio_metadata_only: [".mp3", ".wav", ".aiff", ".aif", ".m4a", ".flac", ".mid", ".midi"],
    graphics_metadata_only: [".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".gif", ".svg"],
    video_metadata_only: [".mp4", ".mov", ".m4v", ".mpeg", ".mpg"]
  },
  exclusions: {
    prune_names: ["Duplicate Review", ".Spotlight-V100", ".fseventsd", ".DocumentRevisions-V100", ".Trashes", ".TemporaryItems", "#recycle", ".DS_Store"],
    prune_extensions: [".app", ".pkg", ".bundle"],
    skip_hidden_dotfiles_by_default: true,
    skip_broken_symlinks: true
  },
  limits: {
    max_document_extract_bytes: 52428800,
    max_extracted_text_bytes: 2097152,
    max_binary_metadata_bytes: 2147483648,
    max_results: 25,
    max_read_characters: 50000
  },
  symlinks: {
    follow_symlinks: false,
    allow_symlink_metadata_inside_root: true,
    reject_targets_outside_approved_root: true,
    skip_broken_symlinks: true
  }
});

writeJson(appConfigPath, {
  policyVersion: "music-incremental-validation",
  contentRoots: {
    approvedDocuments: [path.join(projectRoot, "tests", "fixtures", "content", "approved")],
    mediaTranscripts: [path.join(projectRoot, "tests", "fixtures", "media")]
  },
  writeRoots: {
    audit: path.join(outputBase, "audit"),
    database: path.join(outputBase, "database"),
    indexes: path.join(outputBase, "indexes"),
    temp: path.join(outputBase, "temp")
  },
  metadata: {
    collectionsPath: path.join(projectRoot, "tests", "fixtures", "collections.json"),
    documentsPath: path.join(projectRoot, "tests", "fixtures", "documents.json"),
    mediaPath: path.join(projectRoot, "tests", "fixtures", "media.json"),
    personasPath: path.join(projectRoot, "config", "music-personas.production.json")
  },
  limits: {
    maxQueryLength: 120,
    maxResults: 25,
    maxReadCharacters: 50000,
    maxSummaryDocuments: 3,
    maxSummaryCharacters: 1200
  },
  musicArchive: {
    enabled: true,
    allowRealSource: true,
    configPath: musicConfigPath,
    metadataPath: path.join(outputBase, "manifests", "current-manifest.json"),
    outputBase,
    previousManifestPath: path.join(outputBase, "manifests", "previous-manifest.json")
  }
});

const first = runIndex(["--write"]);
fs.writeFileSync(path.join(sourceRoot, "Lyrics", "Changed.txt"), "after\n");
fs.writeFileSync(path.join(sourceRoot, "Lyrics", "Added.txt"), "new\n");
fs.unlinkSync(path.join(sourceRoot, "Songs", "Missing.mp3"));
const second = runIndex(["--incremental"]);

const checks = {
  added: second.added === 1,
  changed: second.changed === 1,
  missing: second.missing === 1,
  unchanged: second.unchanged === 1,
  previousManifestPreserved: fs.existsSync(path.join(outputBase, "manifests", "previous-manifest.json")),
  rollbackManifestCreated: typeof second.rollbackPath === "string" && fs.existsSync(second.rollbackPath)
};
if (!Object.values(checks).every(Boolean)) {
  throw new Error(`Incremental validation failed: ${JSON.stringify({ checks, first, second }, null, 2)}`);
}

console.log(JSON.stringify({
  runRoot,
  first,
  second,
  checks
}, null, 2));
