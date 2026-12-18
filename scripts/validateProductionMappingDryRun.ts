import path from "node:path";
import { validateProductionMappingDryRun } from "../src/legacy/productionMappingDryRun.js";

const projectRoot = process.cwd();
const configPath = path.join(projectRoot, "config", "production-mapping.m2.dry-run.json");
const result = await validateProductionMappingDryRun(configPath, projectRoot);

console.log(JSON.stringify({
  status: "validated",
  ...result
}, null, 2));
