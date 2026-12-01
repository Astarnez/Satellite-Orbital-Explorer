// =====================================================================
// Optional Extension (Part 9): Live CelesTrak GP JSON with 2-hour cache
// =====================================================================

import fs from "node:fs";
import path from "node:path";
import { IN_DIR, LIVE_GROUP } from "./stage1-setup.js";
import { extractInputs, readGpJson, printSats } from "./stage2-load-gp.js";

const CACHE_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
const REQUEST_TIMEOUT_MS = 30_000;

export async function applyLiveGroupExtension({
  liveGroup = LIVE_GROUP,
  sats,
  sourceNote,
} = {}) {
  if (!liveGroup) {
    console.log("LIVE_GROUP is null: using the workshop snapshot.");
    return { sats, sourceNote, usedLiveData: false };
  }

  const groupCode = String(liveGroup).trim();
  const cachePath = path.join(IN_DIR, `gp_${groupCode}.json`);
  const isStaleOrMissing =
    !fs.existsSync(cachePath) || Date.now() - fs.statSync(cachePath).mtimeMs > CACHE_MAX_AGE_MS;

  if (isStaleOrMissing) {
    const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(
      groupCode
    )}&FORMAT=JSON`;
    console.log(`Downloading ${url}`);

    const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) {
      throw new Error(`CelesTrak request failed (${response.status} ${response.statusText}) for ${url}`);
    }

    const payload = await response.json();
    if (!Array.isArray(payload) || payload.length === 0) {
      throw new Error(`CelesTrak returned no records for group "${groupCode}".`);
    }

    fs.writeFileSync(cachePath, JSON.stringify(payload), "utf-8");
  }

  const retrievedDate = new Date(fs.statSync(cachePath).mtimeMs);
  const allGroupSats = readGpJson(cachePath);
  const selectedSats = [...allGroupSats]
    .sort((a, b) => Number(a.NORAD_CAT_ID) - Number(b.NORAD_CAT_ID))
    .slice(0, 4);

  if (selectedSats.length === 0) {
    throw new Error(`No valid satellite records available for group "${groupCode}".`);
  }

  const retrievedUtcStr = retrievedDate.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const updatedSourceNote = `Live CelesTrak GP JSON, group ${groupCode}, retrieved ${retrievedUtcStr}`;

  console.log(updatedSourceNote);
  printSats(selectedSats);

  return {
    sats: selectedSats,
    sourceNote: updatedSourceNote,
    usedLiveData: true,
    cachePath,
  };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  extractInputs();
  const snapshotSats = readGpJson(path.join(IN_DIR, "orbital_elements.json"));
  const manifest = JSON.parse(fs.readFileSync(path.join(IN_DIR, "data_manifest.json"), "utf-8"));
  const snapshotNote = `Workshop snapshot: native CelesTrak GP JSON retrieved ${manifest.retrieved_utc}`;

  await applyLiveGroupExtension({
    liveGroup: LIVE_GROUP,
    sats: snapshotSats,
    sourceNote: snapshotNote,
  });
}