cat <<'EOF' > src/stage1-setup.js
// =====================================================================
// Stage 1: Constants, workspace folders, and configuration
// Satellite Orbit Explorer · built during Space Career Week 2026 · GNSS Academy
// Conventions: UTC-aware timestamps, km, km/s
// =====================================================================

import fs from "node:fs";
import path from "node:path";

// Physical constants
export const MU_EARTH_KM3_S2 = 398600.4418; // Earth gravitational parameter [km^3/s^2]
export const EARTH_RADIUS_KM = 6378.137;    // Earth equatorial radius [km], spherical model

// Workspace folders (local project directory)
export const BASE_DIR = path.resolve("satellite_orbits");
export const IN_DIR = path.join(BASE_DIR, "IN");
export const OUT_DIR = path.join(BASE_DIR, "OUT");

fs.mkdirSync(IN_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

// Simulation configuration
export const STEP_SECONDS = 5;        // propagation time step [s]
export const DURATION_HOURS = 24;     // propagation window [h]
export const LIVE_GROUP = "GALILEO";       // optional extension: e.g. 'GALILEO' for live CelesTrak data

console.log(
  `Window: ${DURATION_HOURS} h at ${STEP_SECONDS} s steps | live data: ${
    LIVE_GROUP ?? "off (workshop snapshot)"
  }`
);
console.log(`IN_DIR:  ${IN_DIR}\nOUT_DIR: ${OUT_DIR}`);
EOF