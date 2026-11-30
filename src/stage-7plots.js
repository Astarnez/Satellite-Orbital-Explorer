// =====================================================================
// Stage 7: Coastline loader and ground-track / speed visualizations
// =====================================================================

import fs from "node:fs";
import path from "node:path";
import { IN_DIR, OUT_DIR } from "./stage1-setup.js";
import { extractInputs } from "./stage2-load-gp.js";
import { loadElementsFromInputs } from "./stage3-parse-elements.js";
import { buildTimeGrid } from "./stage4-time-grid.js";
import { propagate } from "./stage5-propagate.js";

// Matplotlib tab10 hex equivalents for ['tab:blue', 'tab:orange', 'tab:green', 'tab:red']
export const COLORS = ["#1f77b4", "#ff7f0e", "#2ca02c", "#d62728"];

export function loadCoastline(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Coastline file not found: ${filePath}`);
  }

  const rawLines = fs.readFileSync(filePath, "utf-8").split(/\r?\n/);
  const segments = [];
  let currentSegment = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    // Blank lines separate disconnected coastline segments; never join across them
    if (trimmed === "") {
      if (currentSegment.length > 0) {
        segments.push(currentSegment);
        currentSegment = [];
      }
      continue;
    }

    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) {
      throw new Error(`Invalid coastline coordinate line in ${filePath}: "${rawLine}"`);
    }

    // world_map.txt stores 'latitude longitude' per line (latitude FIRST)
    const lat = Number(parts[0]);
    const lon = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`Non-numeric coastline coordinates in ${filePath}: "${rawLine}"`);
    }

    currentSegment.push([lon, lat]);
  }

  if (currentSegment.length > 0) {
    segments.push(currentSegment);
  }

  if (segments.length === 0) {
    throw new Error(`No coastline segments found in ${filePath}`);
  }

  return segments;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildGroundTracksHtml(elements, tracks, coastlineSegments) {
  if (!Array.isArray(elements) || elements.length === 0) {
    throw new Error("buildGroundTracksHtml requires non-empty elements.");
  }
  if (!Array.isArray(tracks) || tracks.length !== elements.length) {
    throw new Error("buildGroundTracksHtml requires tracks matching elements.");
  }
  if (!Array.isArray(coastlineSegments)) {
    throw new Error("buildGroundTracksHtml requires coastlineSegments.");
  }

  const width = 1200;
  const height = 640;
  const pad = { top: 48, right: 28, bottom: 56, left: 64 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xScale = (lon) => pad.left + ((lon + 180) / 360) * plotW;
  const yScale = (lat) => pad.top + ((90 - lat) / 180) * plotH;

  const coastPaths = coastlineSegments
    .map((seg) => {
      if (seg.length === 0) return "";
      const d = seg
        .map(([lon, lat], idx) => `${idx === 0 ? "M" : "L"}${xScale(lon).toFixed(2)},${yScale(lat).toFixed(2)}`)
        .join(" ");
      return `<path d="${d}" fill="none" stroke="#9aa0a6" stroke-width="0.9" />`;
    })
    .filter(Boolean)
    .join("\n        ");

  const satSeries = elements.map((el, idx) => {
    const color = COLORS[idx % COLORS.length];
    const pts = tracks[idx];
    const circles = pts
      .map(
        (p) =>
          `<circle cx="${xScale(p.lon_deg).toFixed(2)}" cy="${yScale(p.lat_deg).toFixed(2)}" r="1.35" fill="${color}" fill-opacity="0.85" />`
      )
      .join("\n          ");
    return { label: el.label, color, circles };
  });

  const legendItems = satSeries
    .map(
      (s) => `
      <div class="legend-item">
        <span class="swatch" style="background:${s.color};"></span>
        <span>${escapeHtml(s.label)}</span>
      </div>`
    )
    .join("");

  const xTicks = [-180, -135, -90, -45, 0, 45, 90, 135, 180]
    .map((lon) => {
      const x = xScale(lon).toFixed(2);
      return `<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" stroke="#eceff1" stroke-width="1" />
              <line x1="${x}" y1="${pad.top + plotH}" x2="${x}" y2="${pad.top + plotH + 5}" stroke="#444" stroke-width="1" />
              <text x="${x}" y="${pad.top + plotH + 20}" text-anchor="middle" font-size="11" fill="#333">${lon}°</text>`;
    })
    .join("\n        ");

  const yTicks = [-90, -60, -30, 0, 30, 60, 90]
    .map((lat) => {
      const y = yScale(lat).toFixed(2);
      return `<line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="#eceff1" stroke-width="1" />
              <line x1="${pad.left - 5}" y1="${y}" x2="${pad.left}" y2="${y}" stroke="#444" stroke-width="1" />
              <text x="${pad.left - 10}" y="${(Number(y) + 4).toFixed(2)}" text-anchor="end" font-size="11" fill="#333">${lat}°</text>`;
    })
    .join("\n        ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Ground Tracks</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 16px; background: #fff; color: #111; }
    .legend { display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 10px; font-size: 13px; }
    .legend-item { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }
    svg { max-width: 100%; height: auto; border: 1px solid #cfd8dc; background: #ffffff; }
  </style>
</head>
<body>
  <h2>Satellite Ground Tracks (Lon / Lat)</h2>
  <div class="legend">${legendItems}</div>
  <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="#fafafa" />
    ${xTicks}
    ${yTicks}
    <g id="coastline">${coastPaths}</g>
    ${satSeries.map((s) => `<g id="${escapeHtml(s.label)}">${s.circles}</g>`).join("\n    ")}
    <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="none" stroke="#444" stroke-width="1" />
    <text x="${pad.left + plotW / 2}" y="${height - 10}" text-anchor="middle" font-size="12" fill="#222">Longitude [deg]</text>
    <text x="18" y="${pad.top + plotH / 2}" text-anchor="middle" font-size="12" fill="#222" transform="rotate(-90 18 ${pad.top + plotH / 2})">Latitude [deg]</text>
  </svg>
</body>
</html>`;
}

export function buildVelocityTimeseriesHtml(elements, tracks) {
  if (!Array.isArray(elements) || elements.length === 0) {
    throw new Error("buildVelocityTimeseriesHtml requires non-empty elements.");
  }
  if (!Array.isArray(tracks) || tracks.length !== elements.length) {
    throw new Error("buildVelocityTimeseriesHtml requires tracks matching elements.");
  }

  const count = elements.length;
  const width = 1200;
  const subplotH = 165;
  const gap = 24;
  const pad = { top: 42, right: 28, bottom: 56, left: 72 };
  const plotW = width - pad.left - pad.right;
  const totalH = pad.top + count * subplotH + (count - 1) * gap + pad.bottom;

  const allTimes = tracks.flat().map((p) => p.time.getTime());
  const tMin = Math.min(...allTimes);
  const tMax = Math.max(...allTimes);
  const tSpan = Math.max(1, tMax - tMin);
  const xScale = (ms) => pad.left + ((ms - tMin) / tSpan) * plotW;

  const xTickFractions = [0, 0.25, 0.5, 0.75, 1];
  const bottomY = pad.top + count * subplotH + (count - 1) * gap;

  const sharedXTicks = xTickFractions
    .map((frac) => {
      const ms = tMin + frac * tSpan;
      const x = xScale(ms).toFixed(2);
      const label = new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z";
      return `<line x1="${x}" y1="${bottomY}" x2="${x}" y2="${bottomY + 5}" stroke="#444" stroke-width="1" />
              <text x="${x}" y="${bottomY + 20}" text-anchor="middle" font-size="11" fill="#333">${label}</text>`;
    })
    .join("\n      ");

  const panels = elements
    .map((el, idx) => {
      const pts = tracks[idx];
      const color = COLORS[idx % COLORS.length];
      const topY = pad.top + idx * (subplotH + gap);
      const speeds = pts.map((p) => p.speed_km_s);
      const sMin = Math.min(...speeds);
      const sMax = Math.max(...speeds);
      const padSpan = Math.max(1e-4, (sMax - sMin) * 0.12);
      const yLow = sMin - padSpan;
      const yHigh = sMax + padSpan;
      const yScale = (v) => topY + subplotH - ((v - yLow) / (yHigh - yLow)) * subplotH;

      const vGridLines = xTickFractions
        .map((frac) => {
          const x = xScale(tMin + frac * tSpan).toFixed(2);
          return `<line x1="${x}" y1="${topY}" x2="${x}" y2="${topY + subplotH}" stroke="#f0f2f5" stroke-width="1" />`;
        })
        .join("\n        ");

      const midVal = (yLow + yHigh) / 2;
      const yTicks = [yLow, midVal, yHigh]
        .map((val) => {
          const y = yScale(val).toFixed(2);
          return `<line x1="${pad.left - 4}" y1="${y}" x2="${pad.left}" y2="${y}" stroke="#444" stroke-width="1" />
                  <text x="${pad.left - 8}" y="${(Number(y) + 4).toFixed(2)}" text-anchor="end" font-size="10.5" fill="#333">${val.toFixed(3)}</text>`;
        })
        .join("\n        ");

      // Downsample slightly for crisp SVG rendering while preserving full min/max features
      const step = Math.max(1, Math.floor(pts.length / 2000));
      const sampled = [];
      for (let i = 0; i < pts.length; i += step) sampled.push(pts[i]);
      if (sampled[sampled.length - 1] !== pts[pts.length - 1]) sampled.push(pts[pts.length - 1]);

      const pathD = sampled
        .map(
          (p, i) =>
            `${i === 0 ? "M" : "L"}${xScale(p.time.getTime()).toFixed(2)},${yScale(p.speed_km_s).toFixed(2)}`
        )
        .join(" ");

      return `
      <rect x="${pad.left}" y="${topY}" width="${plotW}" height="${subplotH}" fill="#fafafa" stroke="#cfd8dc" stroke-width="1" />
      ${vGridLines}
      ${yTicks}
      <path d="${pathD}" fill="none" stroke="${color}" stroke-width="1.6" />
      <text x="${pad.left + 8}" y="${topY + 15}" font-size="11.5" font-weight="600" fill="${color}">${escapeHtml(el.label)} (min ${sMin.toFixed(3)}, max ${sMax.toFixed(3)} km/s)</text>`;
    })
    .join("\n    ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Orbital Speed Timeseries</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 16px; background: #fff; color: #111; }
    svg { max-width: 100%; height: auto; background: #ffffff; }
  </style>
</head>
<body>
  <h2>Orbital Speed Over UTC Time Window</h2>
  <svg viewBox="0 0 ${width} ${totalH}" width="${width}" height="${totalH}" xmlns="http://www.w3.org/2000/svg">
    ${panels}
    ${sharedXTicks}
    <text x="${pad.left + plotW / 2}" y="${totalH - 10}" text-anchor="middle" font-size="12" fill="#222">Time [UTC]</text>
    <text x="18" y="${bottomY / 2}" text-anchor="middle" font-size="12" fill="#222" transform="rotate(-90 18 ${bottomY / 2})">Speed [km/s]</text>
  </svg>
</body>
</html>`;
}

export function generateStage7Plots(elements, tracks) {
  extractInputs();
  const coastPath = path.join(IN_DIR, "world_map.txt");
  const coastlineSegments = loadCoastline(coastPath);

  const groundTracksPath = path.join(OUT_DIR, "ground_tracks.html");
  const velocitySeriesPath = path.join(OUT_DIR, "velocity_timeseries.html");

  fs.writeFileSync(groundTracksPath, buildGroundTracksHtml(elements, tracks, coastlineSegments), "utf-8");
  fs.writeFileSync(velocitySeriesPath, buildVelocityTimeseriesHtml(elements, tracks), "utf-8");

  return {
    coastlineSegments,
    groundTracksPath,
    velocitySeriesPath,
  };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

export let coastline = null;
export let plotOutputs = null;

if (isMain) {
  const elements = loadElementsFromInputs();
  const { times } = buildTimeGrid(elements);
  const tracks = elements.map((el) => propagate(el, times));

  plotOutputs = generateStage7Plots(elements, tracks);
  coastline = plotOutputs.coastlineSegments;

  console.log(`Loaded ${coastline.length} coastline segments from world_map.txt.`);
  console.log(`Saved ground tracks chart: ${plotOutputs.groundTracksPath}`);
  console.log(`Saved speed timeseries chart: ${plotOutputs.velocitySeriesPath}`);
}