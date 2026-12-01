// =====================================================================
// Stage 4: Common UTC time grid across all satellites
// =====================================================================

import path from "node:path";
import { STEP_SECONDS, DURATION_HOURS } from "./stage1-setup.js";
import { loadElementsFromInputs } from "./stage3-parse-elements.js";

const MS_PER_SECOND = 1000;
const SECONDS_PER_DAY = 86400;
const STALE_THRESHOLD_DAYS = 7;

function formatUtcMinute(dateObj) {
  const iso = dateObj.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

export function buildTimeGrid(elements, stepSeconds = STEP_SECONDS, durationHours = DURATION_HOURS) {
  if (!Array.isArray(elements) || elements.length === 0) {
    throw new Error("buildTimeGrid requires a non-empty array of parsed satellite elements.");
  }
  if (!Number.isInteger(stepSeconds) || stepSeconds <= 0) {
    throw new Error(`Invalid STEP_SECONDS: ${stepSeconds}`);
  }
  if (!Number.isFinite(durationHours) || durationHours <= 0) {
    throw new Error(`Invalid DURATION_HOURS: ${durationHours}`);
  }

  // Find the newest epoch among all satellites, then floor to 00:00:00.000 UTC
  const newestEpoch = elements.reduce(
    (latest, el) => (el.epoch.getTime() > latest.getTime() ? el.epoch : latest),
    elements[0].epoch
  );

  const start = new Date(
    Date.UTC(
      newestEpoch.getUTCFullYear(),
      newestEpoch.getUTCMonth(),
      newestEpoch.getUTCDate(),
      0,
      0,
      0,
      0
    )
  );

  const durationSeconds = durationHours * 3600;
  if (durationSeconds % stepSeconds !== 0) {
    throw new Error(
      `Duration (${durationSeconds} s) must be evenly divisible by STEP_SECONDS (${stepSeconds} s).`
    );
  }

  const end = new Date(start.getTime() + durationSeconds * MS_PER_SECOND);
  const nPoints = Math.floor((end.getTime() - start.getTime()) / MS_PER_SECOND) / stepSeconds + 1;

  const times = Array.from({ length: nPoints }, (_, k) => {
    return new Date(start.getTime() + k * stepSeconds * MS_PER_SECOND);
  });

  return { start, end, nPoints, times };
}

export function printEpochOffsets(elements, start) {
  console.log(`${"Satellite".padEnd(24, " ")} ${"Offset start - epoch [days]".padStart(28, " ")}`);
  for (const el of elements) {
    const offsetDays = (start.getTime() - el.epoch.getTime()) / MS_PER_SECOND / SECONDS_PER_DAY;
    const flag =
      Math.abs(offsetDays) > STALE_THRESHOLD_DAYS
        ? "   <-- more than 7 days: stale record"
        : "";
    console.log(`${String(el.name).padEnd(24, " ")} ${offsetDays.toFixed(2).padStart(28, " ")}${flag}`);
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

export let start = null;
export let end = null;
export let nPoints = null;
export let times = null;

if (isMain) {
  const elements = loadElementsFromInputs();
  const grid = buildTimeGrid(elements);
  ({ start, end, nPoints, times } = grid);

  console.log(
    `Window (UTC): ${formatUtcMinute(start)} -> ${formatUtcMinute(end)} | step ${STEP_SECONDS} s | ` +
      `${nPoints} points per satellite\n`
  );
  printEpochOffsets(elements, start);
}