// =====================================================================
// Stage 3: Convert GP records -> Kepler elements in model units
// =====================================================================

import path from "node:path";
import fs from "node:fs";
import { MU_EARTH_KM3_S2 } from "./stage1-setup.js";
import { IN_DIR, extractInputs, readGpJson } from "./stage2-load-gp.js";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const SECONDS_PER_DAY = 86400;

export function parseGpEpoch(text) {
  if (typeof text !== "string" || text.trim() === "") {
    throw new Error(`Invalid EPOCH value: ${String(text)}`);
  }
  // CelesTrak epochs are ISO-8601 UTC (sometimes without 'Z' or offset); normalize to UTC
  const normalized = /([zZ]|[+-]\d{2}:?\d{2})$/.test(text.trim())
    ? text.trim()
    : `${text.trim()}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Could not parse EPOCH as UTC date: ${text}`);
  }
  return parsed;
}

export function parseGpElements(rec) {
  if (!rec || typeof rec !== "object") {
    throw new Error("parseGpElements requires a valid GP record object.");
  }

  const meanMotionRevDay = Number(rec.MEAN_MOTION);
  if (!Number.isFinite(meanMotionRevDay) || meanMotionRevDay <= 0) {
    throw new Error(`Invalid MEAN_MOTION for ${rec.OBJECT_NAME ?? "?"}: ${rec.MEAN_MOTION}`);
  }

  // Mean motion: rev/day -> rad/s
  const nRadS = (2 * Math.PI * meanMotionRevDay) / SECONDS_PER_DAY;
  const name = String(rec.OBJECT_NAME);
  const noradId = Number.parseInt(rec.NORAD_CAT_ID, 10);
  if (!Number.isInteger(noradId)) {
    throw new Error(`Invalid NORAD_CAT_ID for ${name}: ${rec.NORAD_CAT_ID}`);
  }

  // Semi-major axis [km] via Kepler's third law: n^2 * a^3 = mu
  const aKm = Math.cbrt(MU_EARTH_KM3_S2 / nRadS ** 2);

  return {
    name,
    norad_id: noradId,
    label: `${name} [${noradId}]`,
    epoch: parseGpEpoch(rec.EPOCH),
    n_rad_s: nRadS,
    a_km: aKm,
    e: Number(rec.ECCENTRICITY), // already dimensionless / decimal
    i_rad: Number(rec.INCLINATION) * DEG_TO_RAD,
    raan_rad: Number(rec.RA_OF_ASC_NODE) * DEG_TO_RAD,
    argp_rad: Number(rec.ARG_OF_PERICENTER) * DEG_TO_RAD,
    M0_rad: Number(rec.MEAN_ANOMALY) * DEG_TO_RAD,
  };
}

function formatUtcCompact(dateObj) {
  const iso = dateObj.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

export function elementsTable(elements) {
  if (!Array.isArray(elements) || elements.length === 0) {
    throw new Error("elementsTable requires a non-empty array of parsed elements.");
  }

  const header =
    `${"Satellite".padEnd(24, " ")} ${"NORAD".padStart(6, " ")}  ` +
    `${"Epoch (UTC)".padEnd(19, " ")} ${"a [km]".padStart(9, " ")} ${"e".padStart(9, " ")} ` +
    `${"i".padStart(7, " ")} ${"RAAN".padStart(7, " ")} ${"argp".padStart(7, " ")} ` +
    `${"M0".padStart(7, " ")}  (angles in deg)`;

  const lines = [header];

  for (const el of elements) {
    const anglesDeg = [
      el.i_rad * RAD_TO_DEG,
      el.raan_rad * RAD_TO_DEG,
      el.argp_rad * RAD_TO_DEG,
      el.M0_rad * RAD_TO_DEG,
    ];
    const formattedAngles = anglesDeg.map((deg) => deg.toFixed(2).padStart(7, " ")).join(" ");

    lines.push(
      `${String(el.name).padEnd(24, " ")} ${String(el.norad_id).padStart(6, " ")}  ` +
        `${formatUtcCompact(el.epoch).padEnd(19, " ")} ${el.a_km.toFixed(1).padStart(9, " ")} ` +
        `${el.e.toFixed(6).padStart(9, " ")} ${formattedAngles}`
    );
  }

  return lines;
}

export function loadElementsFromInputs() {
  extractInputs();
  const gpPath = path.join(IN_DIR, "orbital_elements.json");
  if (!fs.existsSync(gpPath)) {
    throw new Error(`Missing required input file: ${gpPath}`);
  }
  const sats = readGpJson(gpPath);
  return sats.map(parseGpElements);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

export let elements = null;

if (isMain) {
  elements = loadElementsFromInputs();
  console.log(elementsTable(elements).join("\n"));
}