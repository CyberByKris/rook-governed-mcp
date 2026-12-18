import { z } from "zod";

const absolutePathSchema = z.string().min(1).refine((value) => value.startsWith("/"), {
  message: "path must be absolute"
});

export const appConfigSchema = z.object({
  policyVersion: z.string().min(1),
  contentRoots: z.object({
    approvedDocuments: z.array(absolutePathSchema).min(1),
    mediaTranscripts: z.array(absolutePathSchema).min(1)
  }),
  writeRoots: z.object({
    audit: absolutePathSchema,
    database: absolutePathSchema,
    indexes: absolutePathSchema,
    temp: absolutePathSchema
  }),
  metadata: z.object({
    collectionsPath: absolutePathSchema,
    documentsPath: absolutePathSchema,
    mediaPath: absolutePathSchema,
    personasPath: absolutePathSchema
  }),
  limits: z.object({
    maxQueryLength: z.number().int().positive().max(500),
    maxResults: z.number().int().positive().max(25),
    maxReadCharacters: z.number().int().positive().max(50000),
    maxSummaryDocuments: z.number().int().positive().max(10),
    maxSummaryCharacters: z.number().int().positive().max(12000)
  }),
  musicArchive: z.object({
    enabled: z.boolean().default(false),
    allowRealSource: z.boolean().default(false),
    configPath: absolutePathSchema,
    metadataPath: absolutePathSchema,
    outputBase: absolutePathSchema.optional(),
    previousManifestPath: absolutePathSchema.optional()
  }).strict().optional()
}).strict();

export type AppConfig = z.infer<typeof appConfigSchema>;

export const personasConfigSchema = z.object({
  personas: z.array(z.object({
    id: z.string().min(1),
    allowedCollections: z.array(z.string().min(1)),
    allowedClassifications: z.array(z.enum(["test", "internal", "restricted"]))
  }).strict()).min(1)
}).strict();

export type PersonasConfig = z.infer<typeof personasConfigSchema>;
