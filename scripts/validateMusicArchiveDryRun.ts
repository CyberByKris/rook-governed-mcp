import path from "node:path";
import { MusicMetadataRepository, compareMusicManifests } from "../src/music/repository.js";
import type { AppConfig } from "../src/config/schema.js";

const projectRoot = process.cwd();

const fixtureConfig: AppConfig = {
  policyVersion: "music-archive-dry-run",
  contentRoots: {
    approvedDocuments: [path.join(projectRoot, "tests", "fixtures", "content", "approved")],
    mediaTranscripts: [path.join(projectRoot, "tests", "fixtures", "media")]
  },
  writeRoots: {
    audit: path.join(projectRoot, "runtime", "temp", "music-dry-run", "audit"),
    database: path.join(projectRoot, "runtime", "temp", "music-dry-run", "database"),
    indexes: path.join(projectRoot, "runtime", "temp", "music-dry-run", "indexes"),
    temp: path.join(projectRoot, "runtime", "temp", "music-dry-run", "temp")
  },
  metadata: {
    collectionsPath: path.join(projectRoot, "tests", "fixtures", "collections.json"),
    documentsPath: path.join(projectRoot, "tests", "fixtures", "documents.json"),
    mediaPath: path.join(projectRoot, "tests", "fixtures", "media.json"),
    personasPath: path.join(projectRoot, "tests", "fixtures", "music-personas.json")
  },
  limits: {
    maxQueryLength: 120,
    maxResults: 5,
    maxReadCharacters: 8000,
    maxSummaryDocuments: 3,
    maxSummaryCharacters: 1200
  },
  musicArchive: {
    enabled: true,
    allowRealSource: false,
    configPath: path.join(projectRoot, "tests", "fixtures", "music-archive.config.json"),
    metadataPath: path.join(projectRoot, "tests", "fixtures", "music-metadata.json")
  }
};

const repository = new MusicMetadataRepository(fixtureConfig);
const previous = repository.records.slice(0, 2);
const current = [repository.records[0], { ...repository.records[1], logicalSizeBytes: repository.records[1].logicalSizeBytes + 1 }, repository.records[2]];

const report = {
  dryRun: true,
  realMusicContentScanned: false,
  collectionId: repository.config.collectionId,
  sourceMode: repository.config.sourceMode,
  approvedRoot: repository.config.approvedRoot,
  recordCount: repository.records.length,
  citationsUseMusicScheme: repository.records.every((record) => record.citationUri.startsWith("rook://music/")),
  changeSummary: compareMusicManifests(previous, current).reduce<Record<string, number>>((summary, change) => {
    summary[change.status] = (summary[change.status] ?? 0) + 1;
    return summary;
  }, {})
};

console.log(JSON.stringify(report, null, 2));
