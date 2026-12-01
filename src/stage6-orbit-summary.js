// =====================================================================
// Stage 6: Orbit summary metrics, table formatting, and sanity check
// =====================================================================

import assert from "node:assert/strict";
import path from "node:path";
import { EARTH_RADIUS_KM } from "./stage1-setup.js";
import { loadElementsFromInputs } from "./stage3-parse-elements.js";
import { buildTimeGrid } from "./stage4-time-grid.js";
import { propagate } from "./stage5-propagate.js";

const RAD_TO_DEG = 180 / Math.PI;
const SECONDS_PER_HOUR = 3600;

export function orbitSummary(el, pts) {
  if (!el || typeof el !== "object") {
    throw new Error("orbitSummary requires a valid satellite element object.");
  }
  if (!Array.isArray(pts) || pts.length === 0) {
    throw new Error(`orbitSummary requires non-empty propagated points for ${el.name ?? "?"}.`);
  }

  const speeds = pts.map((p) => p.speed_km_s);
  const periodHours = (2 * Math.PI) / el.n_rad_s / SECONDS_PER_HOUR;
  const perigeeKm = el.a_km * (1 - el.e) - EARTH_RADIUS_KM;
  const apogeeKm = el.a_km * (1 + el.e) - EARTH_RADIUS_KM;

  return {
    name: el.name,
    norad_id: el.norad_id,
    period_h: periodHours,
    perigee_km: perigeeKm,
    apogee_km: apogeeKm,
    e: el.e,
    i_deg: el.i_rad * RAD_TO_DEG,
    speed_min: Math.min(...speeds),
    speed_max: Math.max(...speeds),
  };
}

export function summaryTable(summaries) {
  if (!Array.isArray(summaries) || summaries.length === 0) {
    throw new Error("summaryTable requires a non-empty array of orbit summaries.");
  }

  const header =
    `${"Satellite".padEnd(24, " ")} ${"NORAD".padStart(6, " ")} ${"Period [h]".padStart(10, " ")} ` +
    `${"Perigee [km]".padStart(12, " ")} ${"Apogee [km]".padStart(11, " ")} ${"e".padStart(9, " ")} ` +
    `${"i [deg]".padStart(7, " ")} ${"Speed min - max [km/s]".padStart(22, " ")}`;

  const lines = [header];

  for (const s of summaries) {
    const speedRange = `${s.speed_min.toFixed(3).padStart(14, " ")} - ${s.speed_max.toFixed(3)}`;
    lines.push(
      `${String(s.name).padEnd(24, " ")} ${String(s.norad_id).padStart(6, " ")} ` +
        `${s.period_h.toFixed(3).padStart(10, " ")} ${s.perigee_km.toFixed(1).padStart(12, " ")} ` +
        `${s.apogee_km.toFixed(1).padStart(11, " ")} ${s.e.toFixed(6).padStart(9, " ")} ` +
        `${s.i_deg.toFixed(2).padStart(7, " ")} ${speedRange}`
    );
  }

  return lines;
}

export function runSummaryChecks(summaries) {
  for (const s of summaries) {
    if (s.norad_id === 59598) {
      assert.ok(
        s.period_h > 14.0 && s.period_h < 14.2,
        `Galileo period ${s.period_h.toFixed(2)} h: check the mean-motion conversion`
      );
    }
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

export let summaries = null;

if (isMain) {
  const elements = loadElementsFromInputs();
  const { times } = buildTimeGrid(elements);
  const tracks = elements.map((el) => propagate(el, times));

  summaries = elements.map((el, idx) => orbitSummary(el, tracks[idx]));
  console.log(summaryTable(summaries).join("\n"));
  runSummaryChecks(summaries);
}