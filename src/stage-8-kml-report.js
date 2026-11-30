// =====================================================================
// Stage 8: Google Earth KML 2.2 exports, summary report, and output ZIP
// =====================================================================

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { IN_DIR, OUT_DIR, STEP_SECONDS } from "./stage1-setup.js";
import { extractInputs, readGpJson } from "./stage2-load-gp.js";
import { parseGpElements, elementsTable } from "./stage3-parse-elements.js";
import { buildTimeGrid } from "./stage4-time-grid.js";
import { propagate } from "./stage5-propagate.js";
import { orbitSummary, summaryTable } from "./stage6-orbit-summary.js";
import { COLORS, generateStage7Plots } from "./stage7-plots.js";

const KML_NS = "http://www.opengis.net/kml/2.2";
const GX_NS = "http://www.google.com/kml/ext/2.2";
const ICON_URL = "http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png";
const ANIMATION_STEP_SECONDS = 60;

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toHexColor(colorInput) {
  const str = String(colorInput).trim();
  if (/^#[0-9a-fA-F]{6}$/.test(str)) {
    return str.slice(1).toLowerCase();
  }
  if (/^#[0-9a-fA-F]{8}$/.test(str)) {
    return str.slice(1, 7).toLowerCase();
  }
  throw new Error(`Unsupported color format for KML export: ${colorInput}`);
}

// Convert #rrggbb figure color to KML's aabbggrr format (e.g. #1f77b4 -> ffb4771f)
export function kmlColor(idx, colors = COLORS) {
  if (!Array.isArray(colors) || colors.length === 0) {
    throw new Error("kmlColor requires a non-empty colors array.");
  }
  const rgb = toHexColor(colors[idx % colors.length]);
  const rr = rgb.slice(0, 2);
  const gg = rgb.slice(2, 4);
  const bb = rgb.slice(4, 6);
  return `ff${bb}${gg}${rr}`;
}

export function splitAtDateline(pts) {
  if (!Array.isArray(pts) || pts.length === 0) {
    return [];
  }
  const segments = [[pts[0]]];
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (Math.abs(curr.lon_deg - prev.lon_deg) > 180) {
      segments.push([]);
    }
    segments[segments.length - 1].push(curr);
  }
  return segments;
}

function buildStyleDefinitions(elements, colors = COLORS) {
  return elements
    .map((_, idx) => {
      const kmlCol = kmlColor(idx, colors);
      return [
        `    <Style id="sat${idx}">`,
        `      <IconStyle>`,
        `        <color>${kmlCol}</color>`,
        `        <Icon><href>${escapeXml(ICON_URL)}</href></Icon>`,
        `      </IconStyle>`,
        `      <LineStyle>`,
        `        <color>${kmlCol}</color>`,
        `        <width>2</width>`,
        `      </LineStyle>`,
        `    </Style>`,
      ].join("\n");
    })
    .join("\n");
}

export function buildOrbitTracksEcefKml(elements, tracks, colors = COLORS) {
  const styles = buildStyleDefinitions(elements, colors);
  const placemarks = elements
    .map((el, idx) => {
      const pts = tracks[idx];
      const coords = pts
        .map(
          (p) =>
            `${p.lon_deg.toFixed(5)},${p.lat_deg.toFixed(5)},${Math.round(p.alt_km * 1000)}`
        )
        .join(" ");

      return [
        `    <Placemark>`,
        `      <name>${escapeXml(el.label)}</name>`,
        `      <styleUrl>#sat${idx}</styleUrl>`,
        `      <LineString>`,
        `        <altitudeMode>absolute</altitudeMode>`,
        `        <coordinates>${coords}</coordinates>`,
        `      </LineString>`,
        `    </Placemark>`,
      ].join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="${KML_NS}" xmlns:gx="${GX_NS}">
  <Document>
    <name>Multi-Satellite Orbits | Earth-fixed</name>
    <description>Two-body model, spherical Earth: approximate educational paths.</description>
${styles}
${placemarks}
  </Document>
</kml>
`;
}

export function buildOrbitAnimationKml(
  elements,
  tracks,
  stepSeconds = STEP_SECONDS,
  animationStepSeconds = ANIMATION_STEP_SECONDS,
  colors = COLORS
) {
  const stride = Math.max(1, Math.floor(animationStepSeconds / stepSeconds));
  const styles = buildStyleDefinitions(elements, colors);

  const placemarks = elements
    .map((el, idx) => {
      const sampledPts = tracks[idx].filter((_, i) => i % stride === 0);
      const segments = splitAtDateline(sampledPts);

      const gxTracks = segments
        .map((seg) => {
          const whenTags = seg
            .map((p) => `          <when>${p.time.toISOString().slice(0, 19)}Z</when>`)
            .join("\n");
          const coordTags = seg
            .map((p) => `          <gx:coord>${p.lon_deg.toFixed(5)} ${p.lat_deg.toFixed(5)} 0</gx:coord>`)
            .join("\n");

          return [
            `        <gx:Track>`,
            `          <altitudeMode>clampToGround</altitudeMode>`,
            whenTags,
            coordTags,
            `        </gx:Track>`,
          ].join("\n");
        })
        .join("\n");

      return [
        `    <Placemark>`,
        `      <name>${escapeXml(el.label)}</name>`,
        `      <styleUrl>#sat${idx}</styleUrl>`,
        `      <gx:MultiTrack>`,
        gxTracks,
        `      </gx:MultiTrack>`,
        `    </Placemark>`,
      ].join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="${KML_NS}" xmlns:gx="${GX_NS}">
  <Document>
    <name>Multi-Satellite Ground Tracks | Animation</name>
    <description>Press play on the Google Earth time slider (best in Google Earth Pro).</description>
${styles}
${placemarks}
  </Document>
</kml>
`;
}

function formatUtcMinute(dateObj) {
  const iso = dateObj.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

export function buildOrbitReportText({
  sourceNote,
  start,
  end,
  stepSeconds,
  nPoints,
  summaries,
  elements,
}) {
  return [
    "Satellite Orbit Report - built during Space Career Week 2026, GNSS Academy",
    "",
    `Data:   ${sourceNote}`,
    `Window: ${formatUtcMinute(start)} -> ${formatUtcMinute(end)} UTC, ${stepSeconds} s steps, ${nPoints} points per satellite`,
    "Model:  two-body Kepler propagation of GP mean elements, spherical Earth, GMST rotation, no drag, no J2. Educational approximation, not precision orbit prediction.",
    "",
    "ORBIT SUMMARY",
    ...summaryTable(summaries),
    "",
    "ORBITAL ELEMENTS AT EPOCH",
    ...elementsTable(elements),
    "",
  ].join("\n");
}

export function packageStage8Outputs({
  elements,
  tracks,
  summaries,
  start,
  end,
  nPoints,
  sourceNote,
  plotPaths,
}) {
  const ecefKmlPath = path.join(OUT_DIR, "orbit_tracks_ecef.kml");
  const animKmlPath = path.join(OUT_DIR, "orbit_animation.kml");
  const reportPath = path.join(OUT_DIR, "orbit_report.txt");
  const zipPath = path.join(OUT_DIR, "satellite_orbit_outputs.zip");

  fs.writeFileSync(ecefKmlPath, buildOrbitTracksEcefKml(elements, tracks), "utf-8");
  fs.writeFileSync(animKmlPath, buildOrbitAnimationKml(elements, tracks), "utf-8");
  fs.writeFileSync(
    reportPath,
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

  const deliverables = [
    path.basename(plotPaths.groundTracksPath),
    path.basename(plotPaths.velocitySeriesPath),
    path.basename(ecefKmlPath),
    path.basename(animKmlPath),
    path.basename(reportPath),
  ];

  for (const name of deliverables) {
    const fullPath = path.join(OUT_DIR, name);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Missing expected deliverable before zipping: ${fullPath}`);
    }
  }

  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }

  try {
    execFileSync("zip", ["-j", zipPath, ...deliverables.map((d) => path.join(OUT_DIR, d))], {
      stdio: "pipe",
    });
  } catch (err) {
    throw new Error(
      `Failed to create ${zipPath}. Ensure 'zip' is installed on your system. (${err.message})`
    );
  }

  return {
    ecefKmlPath,
    animKmlPath,
    reportPath,
    zipPath,
    deliverables,
  };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  extractInputs();
  const sats = readGpJson(path.join(IN_DIR, "orbital_elements.json"));
  const manifest = JSON.parse(fs.readFileSync(path.join(IN_DIR, "data_manifest.json"), "utf-8"));
  if (!manifest || typeof manifest.retrieved_utc !== "string") {
    throw new Error("data_manifest.json is missing 'retrieved_utc'.");
  }
  const sourceNote = `Workshop snapshot: native CelesTrak GP JSON retrieved ${manifest.retrieved_utc}`;

  const elements = sats.map(parseGpElements);
  const { start, end, nPoints, times } = buildTimeGrid(elements);
  const tracks = elements.map((el) => propagate(el, times));
  const summaries = elements.map((el, idx) => orbitSummary(el, tracks[idx]));
  const plotPaths = generateStage7Plots(elements, tracks);

  const stage8Result = packageStage8Outputs({
    elements,
    tracks,
    summaries,
    start,
    end,
    nPoints,
    sourceNote,
    plotPaths,
  });

  console.log("Written: orbit_tracks_ecef.kml, orbit_animation.kml, orbit_report.txt");
  console.log(`\n${path.basename(stage8Result.zipPath)}:`);
  for (const name of stage8Result.deliverables) {
    const sizeKb = Math.round(fs.statSync(path.join(OUT_DIR, name)).size / 1024);
    console.log(`  ${name.padEnd(28, " ")} ${String(sizeKb).padStart(6, " ")} KB`);
  }
}