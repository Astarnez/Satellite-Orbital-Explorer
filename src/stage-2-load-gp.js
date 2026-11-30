// =====================================================================
// Stage 2: Load/extract input files and validate OMM GP JSON records
// =====================================================================

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { IN_DIR } from "./stage1-setup.js";

const INPUT_FILES = ["orbital_elements.json", "data_manifest.json", "world_map.txt"];
const SEARCH_DIRS = [path.resolve("inputs"), IN_DIR];

const GP_FIELDS = [
  "OBJECT_NAME",
  "NORAD_CAT_ID",
  "EPOCH",
  "MEAN_MOTION",
  "ECCENTRICITY",
  "INCLINATION",
  "RA_OF_ASC_NODE",
  "ARG_OF_PERICENTER",
  "MEAN_ANOMALY",
];

function findInputZip() {
  // Look for an archive matching orbit_workshop_inputs*.zip in local search folders
  for (const dir of SEARCH_DIRS) {
    if (!fs.existsSync(dir)) continue;
    const matches = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith("orbit_workshop_inputs") && name.endsWith(".zip"))
      .sort();

    for (const file of matches) {
      const candidate = path.join(dir, file);
      if (fs.statSync(candidate).isFile() && fs.statSync(candidate).size > 0) {
        return candidate;
      }
    }
  }
  return null;
}

function hasAllInputFiles(dir) {
  return INPUT_FILES.every((name) => fs.existsSync(path.join(dir, name)));
}

export function extractInputs() {
  // Already extracted in IN_DIR: nothing to extract
  if (hasAllInputFiles(IN_DIR)) {
    return;
  }

  // Check if the three files were already placed directly in ./inputs
  const inputsDir = path.resolve("inputs");
  if (hasAllInputFiles(inputsDir)) {
    for (const name of INPUT_FILES) {
      fs.copyFileSync(path.join(inputsDir, name), path.join(IN_DIR, name));
    }
    console.log(`Copied ${INPUT_FILES.length} input files from ./inputs into ${IN_DIR}.`);
    return;
  }

  // Otherwise extract from orbit_workshop_inputs*.zip using system unzip
  const zipPath = findInputZip();
  if (!zipPath) {
    throw new Error(
      `Missing input files in ${IN_DIR} and no orbit_workshop_inputs*.zip found in ./inputs. ` +
        `Place the ZIP or extracted files (${INPUT_FILES.join(", ")}) in ./inputs and run again.`
    );
  }

  try {
    execFileSync("unzip", ["-o", zipPath, ...INPUT_FILES, "-d", IN_DIR], { stdio: "pipe" });
  } catch (err) {
    throw new Error(
      `Failed to extract ${INPUT_FILES.join(", ")} from ${zipPath}. ` +
        `Ensure 'unzip' is installed or extract those files manually into ${IN_DIR}. (${err.message})`
    );
  }

  if (!hasAllInputFiles(IN_DIR)) {
    throw new Error(`Archive ${zipPath} did not contain all expected files: ${INPUT_FILES.join(", ")}.`);
  }

  console.log(`Extracted ${INPUT_FILES.length} files from ${path.basename(zipPath)} into ${IN_DIR}.`);
}

export function readGpJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`GP JSON file not found: ${filePath}`);
  }

  const rawText = fs.readFileSync(filePath, "utf-8");
  const records = JSON.parse(rawText);

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`${filePath} must contain a non-empty JSON list of GP records.`);
  }

  for (const rec of records) {
    if (!rec || typeof rec !== "object") {
      throw new Error(`Invalid record in ${filePath}: expected an object.`);
    }
    const missing = GP_FIELDS.filter((key) => !(key in rec));
    if (missing.length > 0) {
      const satName = rec.OBJECT_NAME ?? "?";
      throw new Error(`${satName} is missing required GP fields: ${missing.join(", ")}.`);
    }
  }

  return records;
}

export function printSats(sats) {
  for (const s of sats) {
    const name = String(s.OBJECT_NAME).padEnd(24, " ");
    const norad = String(s.NORAD_CAT_ID).padEnd(7, " ");
    console.log(`  ${name} NORAD ${norad} EPOCH ${s.EPOCH}`);
  }
}

// Run Stage 2 when executed directly as a script
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

export let sats = null;
export let dataManifest = null;
export let sourceNote = null;

if (isMain) {
  extractInputs();
  sats = readGpJson(path.join(IN_DIR, "orbital_elements.json"));
  dataManifest = JSON.parse(fs.readFileSync(path.join(IN_DIR, "data_manifest.json"), "utf-8"));

  if (!dataManifest || typeof dataManifest.retrieved_utc !== "string") {
    throw new Error("data_manifest.json is missing 'retrieved_utc'.");
  }

  sourceNote = `Workshop snapshot: native CelesTrak GP JSON retrieved ${dataManifest.retrieved_utc}`;
  console.log(sourceNote);
  printSats(sats);
}