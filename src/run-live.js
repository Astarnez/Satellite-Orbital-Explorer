import fs from "node:fs";
import path from "node:path";
import { IN_DIR, LIVE_GROUP, OUT_DIR, STEP_SECONDS } from "./src/stage1-setup.js";
import { extractInputs, readGpJson } from "./src/stage2-load-gp.js";
import { parseGpElements } from "./src/stage3-parse-elements.js";
import { buildTimeGrid } from "./src/stage4-time-grid.js";
import { propagate, runPhysicsChecks } from "./src/stage5-propagate.js";
import { orbitSummary, summaryTable, runSummaryChecks } from "./src/stage6-orbit-summary.js";
import { generateStage7Plots } from "./src/stage7-plots.js";
import { applyLiveGroupExtension } from "./src/stage9-live-celestrak.js";
import {
  buildOrbitTracksEcefKml,
  buildOrbitAnimationKml,
  buildOrbitReportText,
} from "./src/stage8-kml-report.js";

extractInputs();
const snapshotSats = readGpJson(path.join(IN_DIR, "orbital_elements.json"));
const manifest = JSON.parse(fs.readFileSync(path.join(IN_DIR, "data_manifest.json"), "utf-8"));
const snapshotNote = `Workshop snapshot: native CelesTrak GP JSON retrieved ${manifest.retrieved_utc}`;

const { sats, sourceNote } = await applyLiveGroupExtension({
  liveGroup: LIVE_GROUP,
  sats: snapshotSats,
  sourceNote: snapshotNote,
});

const elements = sats.map(parseGpElements);
const { start, end, nPoints, times } = buildTimeGrid(elements);
const tracks = elements.map((el) => propagate(el, times));
runPhysicsChecks(elements, tracks);

const summaries = elements.map((el, idx) => orbitSummary(el, tracks[idx]));
console.log("\n" + summaryTable(summaries).join("\n"));
runSummaryChecks(summaries);

const plotPaths = generateStage7Plots(elements, tracks);
fs.writeFileSync(path.join(OUT_DIR, "orbit_tracks_ecef.kml"), buildOrbitTracksEcefKml(elements, tracks), "utf-8");
fs.writeFileSync(path.join(OUT_DIR, "orbit_animation.kml"), buildOrbitAnimationKml(elements, tracks), "utf-8");
fs.writeFileSync(
  path.join(OUT_DIR, "orbit_report.txt"),
  buildOrbitReportText({
    sourceNote,
    start,
    end,
    stepSeconds: STEP_SECONDS,
    nPoints,
    summaries,
    elements,
  }),
  "utf-8"
);

console.log("\nLive run complete. Outputs written to:", OUT_DIR);
console.log("Plots:", plotPaths);