// =====================================================================
// Stage 5: Physics - Kepler's equation, Earth rotation, propagation
// =====================================================================

import assert from "node:assert/strict";
import path from "node:path";
import { MU_EARTH_KM3_S2, EARTH_RADIUS_KM } from "./stage1-setup.js";
import { loadElementsFromInputs } from "./stage3-parse-elements.js";
import { buildTimeGrid } from "./stage4-time-grid.js";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const TWO_PI = 2 * Math.PI;
const MS_PER_SECOND = 1000;
const SECONDS_PER_DAY = 86400;

export const J2000 = new Date(Date.UTC(2000, 0, 1, 12, 0, 0, 0));

function modPositive(value, modulus) {
  return ((value % modulus) + modulus) % modulus;
}

function formatUtcMinute(dateObj) {
  const iso = dateObj.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

export function solveKepler(M, e, tol = 1e-12) {
  // Solve Kepler's equation M = E - e * sin(E) using Newton-Raphson iteration
  let E = e < 0.8 ? M : Math.PI;
  for (let iter = 0; iter < 50; iter += 1) {
    const f = E - e * Math.sin(E) - M;
    const fPrime = 1 - e * Math.cos(E);
    const step = f / fPrime;
    E -= step;
    if (Math.abs(step) < tol) {
      return E;
    }
  }
  throw new Error(`Kepler's equation did not converge (M=${M}, e=${e}).`);
}

export function gmstRad(t) {
  if (!(t instanceof Date) || Number.isNaN(t.getTime())) {
    throw new Error("gmstRad requires a valid Date object.");
  }
  // Days and Julian centuries since J2000.0 (2000-01-01 12:00:00 UTC), IAU-1982 (Meeus eq. 12.4)
  const d = (t.getTime() - J2000.getTime()) / MS_PER_SECOND / SECONDS_PER_DAY;
  const T = d / 36525;
  const thetaDeg =
    280.46061837 +
    360.98564736629 * d +
    0.000387933 * T ** 2 -
    T ** 3 / 38710000;
  return modPositive(thetaDeg, 360) * DEG_TO_RAD;
}

export function propagate(el, times) {
  if (!el || typeof el !== "object") {
    throw new Error("propagate requires a valid satellite element object.");
  }
  if (!Array.isArray(times) || times.length === 0) {
    throw new Error("propagate requires a non-empty array of UTC Date objects.");
  }

  const a = el.a_km;
  const e = el.e;
  const i = el.i_rad;
  const raan = el.raan_rad;
  const argp = el.argp_rad;
  const M0 = el.M0_rad;
  const n = el.n_rad_s;
  const epochMs = el.epoch.getTime();

  const points = [];

  for (const t of times) {
    const dtSeconds = (t.getTime() - epochMs) / MS_PER_SECOND;

    // 1. Mean anomaly M(t) wrapped into [0, 2*pi)
    const M = modPositive(M0 + n * dtSeconds, TWO_PI);

    // 2. Eccentric anomaly E by solving Kepler's equation M = E - e * sin(E)
    const E = solveKepler(M, e);

    // 3. Orbital radius r, true anomaly nu, and argument of latitude u = argp + nu
    const r = a * (1 - e * Math.cos(E));
    const nu = Math.atan2(Math.sqrt(1 - e ** 2) * Math.sin(E), Math.cos(E) - e);
    const u = argp + nu;

    // 4. Inertial (ECI-like) position [km] in geocentric equatorial coordinates
    const cosO = Math.cos(raan);
    const sinO = Math.sin(raan);
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);
    const cosI = Math.cos(i);
    const sinI = Math.sin(i);

    const x = r * (cosO * cosU - sinO * sinU * cosI);
    const y = r * (sinO * cosU + cosO * sinU * cosI);
    const z = r * sinU * sinI;

    // 5. Rotate about Z by GMST theta into Earth-fixed (ECEF-like) coordinates
    const theta = gmstRad(t);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const xEcef = cosT * x + sinT * y;
    const yEcef = -sinT * x + cosT * y;

    // 6. Spherical geocentric latitude, longitude [deg], and altitude above sphere [km]
    const latDeg = Math.atan2(z, Math.hypot(xEcef, yEcef)) * RAD_TO_DEG;
    const lonDeg = Math.atan2(yEcef, xEcef) * RAD_TO_DEG;
    const altKm = r - EARTH_RADIUS_KM;

    // 7. Orbital speed [km/s] from the vis-viva equation: v^2 = mu * (2/r - 1/a)
    const speedKmS = Math.sqrt(MU_EARTH_KM3_S2 * (2 / r - 1 / a));

    points.push({
      time: t,
      lat_deg: latDeg,
      lon_deg: lonDeg,
      alt_km: altKm,
      speed_km_s: speedKmS,
    });
  }

  return points;
}

export function runPhysicsChecks(elements, tracks) {
  assert.ok(
    Math.abs(gmstRad(J2000) * RAD_TO_DEG - 280.46061837) < 1e-6,
    "GMST at J2000 does not match expected ~280.46 deg."
  );

  for (const eTest of [0.0, 0.07, 0.7]) {
    for (const MTest of [0.1, 1.0, 3.0, 6.0]) {
      const ETest = solveKepler(MTest, eTest);
      const residual = Math.abs(ETest - eTest * Math.sin(ETest) - MTest);
      assert.ok(residual < 1e-10, `Kepler residual too large (${residual}) for e=${eTest}, M=${MTest}`);
    }
  }

  console.log(
    `Helpers OK: GMST(J2000) = ${(gmstRad(J2000) * RAD_TO_DEG).toFixed(5)} deg, Kepler residuals < 1e-10.`
  );

  if (Array.isArray(elements) && Array.isArray(tracks)) {
    for (let idx = 0; idx < elements.length; idx += 1) {
      const el = elements[idx];
      const pts = tracks[idx];
      if (el.norad_id === 38652) {
        const lons = pts.map((p) => p.lon_deg);
        const minLon = Math.min(...lons);
        const maxLon = Math.max(...lons);
        console.log(
          `\nSES-5 longitude over the window: ${minLon.toFixed(2)} to ${maxLon.toFixed(2)} deg (expected near +5 deg E)`
        );
        assert.ok(
          minLon > 4 && maxLon < 6,
          "SES-5 is not near 5 deg E: check the GMST formula and the rotation signs"
        );
      }
    }
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

export let tracks = null;

if (isMain) {
  const elements = loadElementsFromInputs();
  const { times } = buildTimeGrid(elements);

  runPhysicsChecks(elements, null);

  tracks = elements.map((el) => propagate(el, times));

  for (let idx = 0; idx < elements.length; idx += 1) {
    const el = elements[idx];
    const pts = tracks[idx];
    console.log(el.label);
    const sampleIndices = [0, Math.floor(pts.length / 2), pts.length - 1];
    for (const sIdx of sampleIndices) {
      const p = pts[sIdx];
      console.log(
        `  ${formatUtcMinute(p.time)} UTC | lat ${p.lat_deg.toFixed(2).padStart(7, " ")} | ` +
          `lon ${p.lon_deg.toFixed(2).padStart(8, " ")} deg | ` +
          `alt ${p.alt_km.toFixed(1).padStart(8, " ")} km | speed ${p.speed_km_s.toFixed(3)} km/s`
      );
    }
  }

  runPhysicsChecks(elements, tracks);
}