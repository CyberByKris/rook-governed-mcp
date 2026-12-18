import fs from "node:fs";
import { personasConfigSchema, type AppConfig, type PersonasConfig } from "../config/schema.js";
import type { Classification } from "../types/domain.js";
import { PolicyError } from "./errors.js";

export class Authorizer {
  private readonly personas: PersonasConfig["personas"];

  constructor(config: AppConfig) {
    if (!fs.existsSync(config.metadata.personasPath)) {
      throw new PolicyError("POLICY_MISSING", "Persona policy is missing");
    }
    const parsed = personasConfigSchema.parse(JSON.parse(fs.readFileSync(config.metadata.personasPath, "utf8")));
    this.personas = parsed.personas;
  }

  assertPersona(personaId: string): void {
    if (!this.personas.some((persona) => persona.id === personaId)) {
      throw new PolicyError("PERSONA_DENIED", "Unknown persona");
    }
  }

  assertAccess(personaId: string, collectionId: string, classification: Classification): void {
    const persona = this.personas.find((entry) => entry.id === personaId);
    if (!persona) {
      throw new PolicyError("PERSONA_DENIED", "Unknown persona");
    }
    if (!persona.allowedCollections.includes(collectionId)) {
      throw new PolicyError("COLLECTION_DENIED", "Persona is not authorized for this collection");
    }
    if (!persona.allowedClassifications.includes(classification)) {
      throw new PolicyError("CLASSIFICATION_DENIED", "Persona is not authorized for this classification");
    }
  }
}
