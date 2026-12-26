// Sky, celestial bodies, clouds, Malé Karpaty silhouette and Danube water.
// All procedural. DOM access only inside draw calls (ctx passed in).

import { clamp, lerp, smoothstep, TAU } from '../core/utils.js';
import { mulberry32 } from '../core/rng.js';

// Time-of-day keyframes (hour -> palette)
// dayTime is in hours [0,24).
const SKY_KEYS = [
  { h: 0,  top: '#050914', hor: '#0d1b2a', sun: '#f4f6f7', mtn: '#0a1420', mtnFar: '#0d1b2a', cloud: '#1b2a3a', ambient: 0.12 },
  { h: 5,  top: '#0d1b2a', hor: '#1a3a5c', sun: '#f4f6f7', mtn: '#12233a', mtnFar: '#1a3a5c', cloud: '#2c3e50', ambient: 0.2 },
  { h: 6.5,top: '#2c3e50', hor: '#e67e22', sun: '#ffd97a', mtn: '#2c3e50', mtnFar: '#4a5b6a', cloud: '#e67e22', ambient: 0.45 },
  { h: 8,  top: '#3498db', hor: '#aed6f1', sun: '#fff8e1', mtn: '#4a6b8a', mtnFar: '#7fb3d5', cloud: '#ffffff', ambient: 0.8 },
  { h: 12, top: '#2e86c1', hor: '#d6eaf8', sun: '#ffffff', mtn: '#5d8ab5', mtnFar: '#a9cce3', cloud: '#ffffff', ambient: 1.0 },
  { h: 16, top: '#3498db', hor: '#fdebd0', sun: '#fff3c4', mtn: '#4a6b8a', mtnFar: '#7fb3d5', cloud: '#fdedec', ambient: 0.9 },
  { h: 18.5,top:'#5d4e8c', hor: '#e67e22', sun: '#ff9d5d', mtn: '#3d2c5a', mtnFar: '#6c4a7a', cloud: '#e67e22', ambient: 0.5 },
  { h: 20, top: '#1a2a4a', hor: '#c0392b', sun: '#ff7043', mtn: '#1a2a3a', mtnFar: '#2c3e50', cloud: '#922b21', ambient: 0.3 },
  { h: 21.5,top:'#050914', hor: '#0d1b2a', sun: '#f4f6f7', mtn: '#0a1420', mtnFar: '#0d1b2a', cloud: '#1b2a3a', ambient: 0.15 },
  { h: 24, top: '#050914', hor: '#0d1b2a', sun: '#f4f6f7', mtn: '#0a1420', mtnFar: '#0d1b2a', cloud: '#1b2a3a', ambient: 0.12 },
];

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixColor(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
}

/** Interpolated sky palette for a given hour. */
export function skyPalette(hour) {
  const h = ((hour % 24) + 24) % 24;
  let a = SKY_KEYS[0], b = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    if (h >= SKY_KEYS[i].h && h <= SKY_KEYS[i + 1].h) { a = SKY_KEYS[i]; b = SKY_KEYS[i + 1]; break; }
  }
  const t = b.h === a.h ? 0 : (h - a.h) / (b.h - a.h);
  return {
    top: mixColor(a.top, b.top, t),
    hor: mixColor(a.hor, b.hor, t),
    sun: mixColor(a.sun, b.sun, t),
    mtn: mixColor(a.mtn, b.mtn, t),
    mtnFar: mixColor(a.mtnFar, b.mtnFar, t),
    cloud: mixColor(a.cloud, b.cloud, t),
    ambient: lerp(a.ambient, b.ambient, t),
  };
}

/** 0 = full night, 1 = full day. */
export function daylightFactor(hour) {
  return skyPalette(hour).ambient;
}

export class Sky {
  constructor() {
    // Pre-generated stars (seeded look, twinkle via time)
    this.stars = [];
    let seed = 12345;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 90; i++) {
      this.stars.push({ x: rand(), y: rand() * 0.55, r: 0.5 + rand() * 1.4, phase: rand() * TAU, speed: 0.5 + rand() * 2 });
    }
    this.clouds = [];
    for (let i = 0; i < 7; i++) {
      this.clouds.push({
        x: rand(), y: 0.06 + rand() * 0.30, s: 0.5 + rand() * 1.1,
        speed: 0.002 + rand() * 0.006, puffs: 3 + Math.floor(rand() * 3),
      });
    }
  }

  /**
   * Draw the full sky backdrop.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} w,h        canvas size (CSS px)
   * @param {number} horizonY   y of the horizon line
   * @param {number} hour       0..24
   * @param {number} skyOffset  accumulated curve parallax (px)
   * @param {number} hillOffset accumulated hill parallax (px)
   * @param {number} time       seconds (for twinkle/drift)
   * @param {object} weather    { fog: 0..1, rain: 0..1, wind: 0..1 }
   */
  draw(ctx, w, h, horizonY, hour, skyOffset, hillOffset, time, weather) {
    const pal = skyPalette(hour);
    const night = 1 - pal.ambient;

    // --- sky gradient ---
    const g = ctx.createLinearGradient(0, 0, 0, horizonY + 4);
    g.addColorStop(0, pal.top);
    g.addColorStop(1, pal.hor);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, horizonY + 4);

    // --- stars ---
    if (night > 0.25) {
      const alpha = smoothstep((night - 0.25) / 0.5);
      for (const s of this.stars) {
        const tw = 0.55 + 0.45 * Math.sin(time * s.speed + s.phase);
        ctx.globalAlpha = alpha * tw * 0.9;
        ctx.fillStyle = '#ffffff';
        const sx = ((s.x * w - skyOffset * 0.05) % w + w) % w;
        ctx.fillRect(sx, s.y * horizonY, s.r, s.r);
      }
      ctx.globalAlpha = 1;
    }

    // --- sun / moon ---
    const dayT = (hour - 6) / 12; // 0 at 6:00, 1 at 18:00
    const isDay = hour >= 6 && hour <= 18;
    const celT = isDay ? dayT : ((hour + 24 - 18) % 24) / 12;
    const celX = w * (0.12 + 0.76 * celT) - skyOffset * 0.03;
    const arc = Math.sin(clamp(celT, 0, 1) * Math.PI);
    const celY = horizonY - arc * horizonY * 0.72 - 10;
    const celR = Math.min(w, h) * (isDay ? 0.045 : 0.032);

    // glow — full-sky radial gradient (no rect edges)
    const glowR = Math.max(w, h) * 0.35;
    const glow = ctx.createRadialGradient(celX, celY, 0, celX, celY, glowR);
    glow.addColorStop(0, isDay ? 'rgba(255,244,200,0.50)' : 'rgba(220,230,255,0.30)');
    glow.addColorStop(0.25, isDay ? 'rgba(255,244,200,0.18)' : 'rgba(220,230,255,0.10)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, horizonY + 4);
    // body
    ctx.beginPath(); ctx.arc(celX, celY, celR, 0, TAU);
    ctx.fillStyle = pal.sun; ctx.fill();
    if (!isDay) {
      // moon craters
      ctx.fillStyle = 'rgba(180,190,210,0.5)';
      ctx.beginPath(); ctx.arc(celX - celR * 0.3, celY - celR * 0.2, celR * 0.22, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(celX + celR * 0.25, celY + celR * 0.3, celR * 0.16, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(celX + celR * 0.1, celY - celR * 0.35, celR * 0.12, 0, TAU); ctx.fill();
    }

    // --- clouds ---
    for (const c of this.clouds) {
      const cx = (((c.x + time * c.speed) % 1.2) - 0.1) * w - skyOffset * 0.08;
      const cy = c.y * horizonY;
      const cw = w * 0.065 * c.s;
      ctx.globalAlpha = 0.30 + 0.22 * (1 - night);
      ctx.fillStyle = pal.cloud;
      for (let i = 0; i < c.puffs; i++) {
        const px = cx + (i - c.puffs / 2) * cw * 0.6;
        const py = cy + Math.sin(i * 2.1) * cw * 0.10;
        ctx.beginPath();
        ctx.ellipse(px, py, cw * (0.55 + 0.18 * Math.sin(i * 1.7)), cw * 0.20, 0, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // --- far mountains (Malé Karpaty), two parallax layers ---
    this._mountains(ctx, w, horizonY, pal.mtnFar, skyOffset * 0.10 + hillOffset * 0.15, 0.16, 41);
    this._mountains(ctx, w, horizonY, pal.mtn, skyOffset * 0.18 + hillOffset * 0.3, 0.10, 77);

    // --- rain grays out the sky ---
    const rainAmt = weather ? (weather.rainAmount ?? 0) : 0;
    if (rainAmt > 0.02) {
      ctx.fillStyle = `rgba(84, 96, 108, ${rainAmt * 0.55})`;
      ctx.fillRect(0, 0, w, horizonY + 4);
    }

    // --- fog band on horizon ---
    const fogAmt = weather ? (weather.fogAmount ?? weather.fog ?? 0) : 0;
    if (fogAmt > 0.01) {
      const fg = ctx.createLinearGradient(0, horizonY - h * 0.10, 0, horizonY + h * 0.06);
      fg.addColorStop(0, 'rgba(200,210,220,0)');
      fg.addColorStop(0.6, `rgba(200,210,220,${0.5 * fogAmt})`);
      fg.addColorStop(1, `rgba(200,210,220,${0.75 * fogAmt})`);
      ctx.fillStyle = fg;
      ctx.fillRect(0, horizonY - h * 0.10, w, h * 0.16);
    }

    return pal;
  }

  _mountains(ctx, w, horizonY, color, offset, heightFactor, seed) {
    const mh = horizonY * heightFactor * 2.2;
    // smoothed ridge line: random peaks averaged with neighbours, drawn as
    // quadratic curves so the range reads as hills, not triangles
    let s = seed;
    const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const N = 26;
    const raw = [];
    for (let i = 0; i <= N; i++) raw.push(0.25 + rand() * 0.75);
    const heights = raw.map((v, i) => {
      const a = raw[Math.max(0, i - 1)];
      const b = raw[Math.min(N, i + 1)];
      return (a + v * 2 + b) / 4;
    });
    const step = w / (N - 2);
    const off = ((offset % step) + step) % step;
    ctx.beginPath();
    ctx.moveTo(-20, horizonY + 2);
    let prevX = -20;
    let prevY = horizonY + 2;
    for (let i = 0; i <= N; i++) {
      const x = i * step - off;
      const y = horizonY - mh * heights[i];
      const midX = (prevX + x) / 2;
      ctx.quadraticCurveTo(prevX, prevY, midX, (prevY + y) / 2);
      prevX = x; prevY = y;
    }
    ctx.lineTo(w + 20, prevY);
    ctx.lineTo(w + 20, horizonY + 2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  /**
   * Danube water strip (embankment / Devín districts).
   * Drawn on one side of the road below the horizon.
   */
  drawWater(ctx, x, y, w, h, time, pal, sunX) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, mixColor('#2e86c1', '#0d1b2a', 1 - pal.ambient));
    g.addColorStop(1, mixColor('#1b4f72', '#050914', 1 - pal.ambient));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // shimmer lines
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 14; i++) {
      const ly = y + (i / 14) * h + Math.sin(time * 1.5 + i * 1.7) * 2;
      const lw = w * (0.1 + 0.25 * ((i * 37) % 10) / 10);
      const lx = x + ((i * 173 + time * 30 * (1 + i % 3)) % (w - lw));
      ctx.globalAlpha = 0.10 + 0.10 * Math.sin(time * 2 + i);
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + lw, ly); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // sun/moon reflection column
    if (sunX !== null && sunX > x && sunX < x + w) {
      const rg = ctx.createLinearGradient(0, y, 0, y + h);
      rg.addColorStop(0, 'rgba(255,240,200,0.35)');
      rg.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = rg;
      const rw = w * 0.06;
      ctx.fillRect(sunX - rw / 2 + Math.sin(time * 2) * 4, y, rw, h);
    }
  }
}

// --- Standalone weather FX: pure functions the renderer can call directly ---

/**
 * Deterministic lightning bolt from the top edge down to the horizon.
 * opts: { w, h, horizonY, seed, intensity } — intensity 0..1 scales alpha.
 * Shape derives only from mulberry32(seed): same seed, same bolt.
 */
export function drawLightningBolt(ctx, opts) {
  if (!ctx || !opts) return;
  const { w, h = 0, horizonY = h * 0.62, seed = 1, intensity = 1 } = opts;
  const alpha = clamp(intensity, 0, 1);
  if (alpha <= 0 || !w || !(horizonY > 0)) return;

  const rnd = mulberry32(seed);
  const jitter = w * 0.03;
  const scale = w / 1280;

  // main channel: 6-10 segments, x jitter +/- w*0.03 per segment
  const segments = 6 + Math.floor(rnd() * 5);
  const main = [{ x: (0.2 + rnd() * 0.6) * w, y: 0 }];
  for (let i = 1; i <= segments; i++) {
    main.push({
      x: main[i - 1].x + (rnd() * 2 - 1) * jitter,
      y: (horizonY * i) / segments,
    });
  }

  // 1-2 short branches splitting off the middle of the channel
  const branches = [];
  const branchCount = 1 + Math.floor(rnd() * 2);
  for (let b = 0; b < branchCount; b++) {
    const start = main[1 + Math.floor(rnd() * (main.length - 2))];
    const dir = rnd() < 0.5 ? -1 : 1;
    const steps = 2 + Math.floor(rnd() * 3);
    const branch = [{ x: start.x, y: start.y }];
    for (let i = 0; i < steps; i++) {
      const prev = branch[branch.length - 1];
      branch.push({
        x: prev.x + dir * jitter * (0.4 + rnd() * 0.8),
        y: prev.y + (horizonY / segments) * (0.4 + rnd() * 0.6),
      });
    }
    branches.push(branch);
  }

  const polyline = (pts, style, width) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  };

  const coreW = (2 + rnd()) * scale;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // wide translucent under-stroke for glow, white-blue core on top
  for (const pts of [main, ...branches]) polyline(pts, 'rgba(150,170,255,0.25)', coreW * 4);
  for (const pts of [main, ...branches]) polyline(pts, 'rgba(235,240,255,0.9)', coreW);
  ctx.restore();
}

/**
 * Shooting stars. Stateless — every frame derives from `time` alone.
 * opts: { w, horizonY, time, night } — night 0..1, only shown when night > 0.4.
 * Meteor i repeats every 7 + i*5 s and flies for the first 0.9 s of each
 * cycle. Start point and velocity are hashed from (i, cycle index), so each
 * appearance is deterministic but varied. The cycle index uses the meteor's
 * local time (time + i*3.7) so the start point stays fixed mid-flight.
 */
export function drawShootingStars(ctx, opts) {
  if (!ctx || !opts) return;
  const { w, horizonY, time = 0, night = 0 } = opts;
  if (night <= 0.4 || !w || !(horizonY > 0)) return;

  for (let i = 0; i < 2; i++) {
    const period = 7 + i * 5;
    const local = time + i * 3.7;
    const t = ((local % period) + period) % period;
    if (t >= 0.9) continue;
    const cycle = Math.floor(local / period);
    const rnd = mulberry32((Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(cycle + 1, 0x85ebca6b)) >>> 0);
    const sx = (0.1 + 0.8 * rnd()) * w;
    const sy = (0.05 + 0.3 * rnd()) * horizonY;
    const vx = 500 + rnd() * 300;
    const vy = 200 + rnd() * 100;

    const hx = sx + vx * t;
    const hy = sy + vy * t;
    const tailX = hx - vx * 0.25;
    const tailY = hy - vy * 0.25;
    const fade = clamp(night, 0, 1) * (1 - t / 0.9);

    ctx.save();
    ctx.globalAlpha = fade;
    const trail = ctx.createLinearGradient(hx, hy, tailX, tailY);
    trail.addColorStop(0, 'rgba(255,255,255,0.9)');
    trail.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = trail;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(tailX, tailY);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.arc(hx, hy, 1.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Faint semicircular rainbow (e.g. after rain). opts: { w, h, horizonY, alpha }.
 * Six concentric bands, red outer to violet inner, top half only.
 * alpha 0..1 fades the whole bow; alpha <= 0 draws nothing.
 */
export function drawRainbow(ctx, opts) {
  if (!ctx || !opts) return;
  const { w, h, horizonY, alpha = 0 } = opts;
  const a = clamp(alpha, 0, 1);
  if (a <= 0 || !w || !h || !(horizonY > 0)) return;

  const cx = w / 2;
  const cy = horizonY + h * 0.1;
  const radius = Math.min(w, h) * 0.45;
  const lw = radius * 0.035;
  const A = 0.16 * a;
  const bands = [
    `rgba(255,80,80,${A})`,
    `rgba(255,180,60,${A})`,
    `rgba(255,240,90,${A})`,
    `rgba(90,220,120,${A})`,
    `rgba(90,160,255,${A})`,
    `rgba(180,120,255,${A})`,
  ];

  ctx.save();
  ctx.lineWidth = lw;
  for (let i = 0; i < bands.length; i++) {
    ctx.strokeStyle = bands[i];
    ctx.beginPath();
    ctx.arc(cx, cy, radius - i * lw, Math.PI, TAU);
    ctx.stroke();
  }
  ctx.restore();
}
