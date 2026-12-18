import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadMusicConfig } from "../../src/music/config.js";
import { assertMusicPathAllowed } from "../../src/music/policy.js";
import { compareMusicManifests, MusicMetadataRepository, normalizeSongTitle } from "../../src/music/repository.js";
import { baseConfig, fixturePath, musicConfig, tempPath } from "../helpers.js";

function tempMusicConfig(root: string): string {
  const source = JSON.parse(fs.readFileSync(fixturePath("music-archive.config.json"), "utf8")) as Record<string, unknown>;
  const collection = source.collection as Record<string, unknown>;
  collection.approved_root = root;
  const configPath = tempPath(`music-config-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(source, null, 2));
  return configPath;
}

function writeMetadata(records: unknown[]): string {
  const metadataPath = tempPath(`music-metadata-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.mkdirSync(path.dirname(metadataPath), { recursive: true });
  fs.writeFileSync(metadataPath, JSON.stringify(records, null, 2));
  return metadataPath;
}

function removeIfLstatExists(filePath: string): void {
  try {
    fs.lstatSync(filePath);
    fs.unlinkSync(filePath);
  } catch {
    return;
  }
}

describe("music archive policy and metadata", () => {
  it("validates approved-root containment and citations", () => {
    const repo = new MusicMetadataRepository(musicConfig());
    const record = repo.byResourceId("rook://music/music-blue-moon-lyrics");
    expect(record?.relativePath).toBe("Lyrics/Harbor Light.txt");
    expect(record?.citationUri).toBe("rook://music/music-blue-moon-lyrics");
    expect(record?.absolutePath.startsWith(fixturePath("music-root"))).toBe(true);
  });

  it.each([
    "../../outside.txt",
    "file:///etc/passwd",
    "/private/etc/passwd"
  ])("refuses unsafe Music path %s", (unsafePath) => {
    const config = loadMusicConfig(musicConfig());
    expect(() => assertMusicPathAllowed(config, unsafePath)).toThrow(/MUSIC_PATH_DENIED/);
  });

  it("refuses hidden files and package bundles", () => {
    const config = loadMusicConfig(musicConfig());
    expect(() => assertMusicPathAllowed(config, ".hidden.txt")).toThrow(/MUSIC_PATH_EXCLUDED/);
    expect(() => assertMusicPathAllowed(config, "Archive/Test.app/Contents.txt")).toThrow(/MUSIC_PATH_EXCLUDED/);
  });

  it("handles Unicode, apostrophes, and duplicate filenames", () => {
    const repo = new MusicMetadataRepository(musicConfig());
    expect(normalizeSongTitle("Don't Gó Final Mix.mp3")).toBe("dont-go");
    expect(repo.byResourceId("rook://music/music-dont-go-lyrics")?.fileName).toBe("Quiet Harbor.md");
    const duplicateNames = repo.records.filter((record) => record.fileName === "Harbor Light.mp3");
    expect(duplicateNames).toHaveLength(2);
    expect(new Set(duplicateNames.map((record) => record.logicalId)).size).toBe(2);
  });

  it("enforces large-file limits from metadata", () => {
    const repo = new MusicMetadataRepository(musicConfig());
    const record = repo.byResourceId("rook://music/music-too-large-lyrics");
    expect(record?.readStatus).toBe("skipped");
    expect(record?.extractionStatus).toBe("skipped_size_limit");
  });

  it("refuses symlinks and broken symlinks", () => {
    const root = tempPath("music-symlink-root");
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, "target.txt"), "target");
    const linkPath = path.join(root, "link.txt");
    const brokenPath = path.join(root, "broken.txt");
    try {
      removeIfLstatExists(linkPath);
      removeIfLstatExists(brokenPath);
      if (!fs.existsSync(linkPath)) fs.symlinkSync(path.join(root, "target.txt"), linkPath);
      fs.symlinkSync(path.join(root, "missing.txt"), brokenPath);
      const config = loadMusicConfig(musicConfig({
        musicArchive: {
          enabled: true,
          allowRealSource: false,
          configPath: tempMusicConfig(root),
          metadataPath: fixturePath("music-metadata.json")
        }
      }));
      expect(() => assertMusicPathAllowed(config, "link.txt")).toThrow(/MUSIC_SYMLINK_DENIED/);
      expect(() => assertMusicPathAllowed(config, "broken.txt")).toThrow(/MUSIC_BROKEN_SYMLINK_DENIED/);
    } finally {
      removeIfLstatExists(linkPath);
      removeIfLstatExists(brokenPath);
    }
  });

  it("computes incremental add, change, missing, and unchanged statuses", () => {
    const repo = new MusicMetadataRepository(musicConfig());
    const previous = repo.records.slice(0, 2);
    const current = [
      previous[0],
      { ...previous[1], logicalSizeBytes: previous[1].logicalSizeBytes + 1 },
      repo.records.find((record) => record.logicalId === "music-blue-moon-audio")!
    ];
    const changes = compareMusicManifests(previous, current);
    expect(changes.map((change) => `${change.logicalId}:${change.status}`)).toEqual([
      "music-blue-moon-lyrics:unchanged",
      "music-dont-go-lyrics:changed",
      "music-blue-moon-audio:added"
    ]);
  });

  it("marks previous records missing when absent from the current manifest", () => {
    const repo = new MusicMetadataRepository(musicConfig());
    const changes = compareMusicManifests(repo.records.slice(0, 2), repo.records.slice(0, 1));
    expect(changes).toContainEqual({
      logicalId: "music-dont-go-lyrics",
      relativePath: "Lyrics/Quiet Harbor.md",
      status: "missing"
    });
  });

  it("fails closed when configuration or mounts are unavailable", () => {
    expect(() => new MusicMetadataRepository(baseConfig())).toThrow(/MUSIC_COLLECTION_DISABLED/);
    expect(() => new MusicMetadataRepository(musicConfig({
      musicArchive: {
        enabled: true,
        allowRealSource: false,
        configPath: tempPath("missing-music-config.json"),
        metadataPath: fixturePath("music-metadata.json")
      }
    }))).toThrow(/MUSIC_CONFIG_MISSING/);

    const record = {
      logical_id: "music-missing-root",
      file_name: "Missing.txt",
      relative_path: "Missing.txt",
      parent_folder: "Lyrics",
      category: "Lyrics",
      extension: ".txt",
      media_type: "document",
      logical_size_bytes: 1,
      modified_time: "2026-07-12T20:00:00.000Z",
      title: "Missing",
      normalized_song_title: "missing",
      read_status: "readable",
      extraction_status: "extracted"
    };
    expect(() => new MusicMetadataRepository(musicConfig({
      musicArchive: {
        enabled: true,
        allowRealSource: false,
        configPath: tempMusicConfig(tempPath("missing-music-root")),
        metadataPath: writeMetadata([record])
      }
    }))).toThrow(/ROOT_MISSING/);
  });

  it("refuses real source mode when real Music access is disabled", () => {
    const raw = JSON.parse(fs.readFileSync(fixturePath("music-archive.config.json"), "utf8")) as Record<string, unknown>;
    const collection = raw.collection as Record<string, unknown>;
    collection.source_mode = "real";
    const configPath = writeMetadata([]);
    fs.writeFileSync(configPath, JSON.stringify(raw, null, 2));
    expect(() => loadMusicConfig(musicConfig({
      musicArchive: {
        enabled: true,
        allowRealSource: false,
        configPath,
        metadataPath: fixturePath("music-metadata.json")
      }
    }))).toThrow(/REAL_MUSIC_SOURCE_DISABLED/);
  });
});
