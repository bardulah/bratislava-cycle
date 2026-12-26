// Procedural sprite art — every visual is drawn in code onto offscreen
// canvases at init. No image assets. DOM access only inside build().
//
// Sprite definition: { canvas, w, h, worldW, worldH, anchor, nightGlow }
//  - worldW/worldH: size in world units (ROAD_WIDTH = 2200 is road half-width)
//  - anchor: 'bottom' (stands on ground) | 'center' (floating pickup)

import { ROAD_WIDTH } from './road.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// ---- drawing helpers -------------------------------------------------------

function rr(ctx, x, y, w, h, r) { // rounded rect path
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function fillRR(ctx, x, y, w, h, r, fill) { rr(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); }
function circle(ctx, x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); }
function ellipse(ctx, x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); }
function rect(ctx, x, y, w, h, fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
function poly(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
}
function vgrad(ctx, x, y, w, h, stops) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  for (const [p, c] of stops) g.addColorStop(p, c);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}
function line(ctx, x1, y1, x2, y2, color, width = 1) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

// ---- vehicles (rear view) --------------------------------------------------

const CAR_COLORS = {
  red: ['#c0392b', '#96281b'],
  blue: ['#2980b9', '#1f5f8b'],
  white: ['#ecf0f1', '#bdc3c7'],
  silver: ['#95a5a6', '#7f8c8d'],
  dark: ['#2c3e50', '#1a252f'],
  yellow: ['#f1c40f', '#c9a207'],
  green: ['#27ae60', '#1e8449'],
  orange: ['#e67e22', '#b95e14'],
};

function drawCar(ctx, w, h, [c1, c2]) {
  // shadow
  ellipse(ctx, w / 2, h - 4, w * 0.46, 6, 'rgba(0,0,0,0.25)');
  // body
  const bodyY = h * 0.30, bodyH = h * 0.58;
  vgrad(ctx, w * 0.06, bodyY, w * 0.88, bodyH, [[0, c1], [1, c2]]);
  rr(ctx, w * 0.06, bodyY, w * 0.88, bodyH, 10); ctx.fill();
  // roof/cabin
  vgrad(ctx, w * 0.16, h * 0.08, w * 0.68, h * 0.30, [[0, c1], [1, c2]]);
  rr(ctx, w * 0.16, h * 0.08, w * 0.68, h * 0.30, 8); ctx.fill();
  // rear window
  fillRR(ctx, w * 0.21, h * 0.13, w * 0.58, h * 0.19, 5, '#1c2833');
  fillRR(ctx, w * 0.23, h * 0.145, w * 0.54, h * 0.06, 3, 'rgba(174, 214, 241, 0.25)');
  // taillights
  fillRR(ctx, w * 0.09, h * 0.42, w * 0.16, h * 0.10, 3, '#ff4d4d');
  fillRR(ctx, w * 0.75, h * 0.42, w * 0.16, h * 0.10, 3, '#ff4d4d');
  fillRR(ctx, w * 0.11, h * 0.44, w * 0.12, h * 0.05, 2, '#ffb3b3');
  fillRR(ctx, w * 0.77, h * 0.44, w * 0.12, h * 0.05, 2, '#ffb3b3');
  // bumper + plate
  rect(ctx, w * 0.06, h * 0.78, w * 0.88, h * 0.10, c2);
  fillRR(ctx, w * 0.40, h * 0.80, w * 0.20, h * 0.07, 2, '#f4f6f7');
  rect(ctx, w * 0.43, h * 0.825, w * 0.14, h * 0.02, '#2c3e50');
  // wheels
  rect(ctx, w * 0.02, h * 0.72, w * 0.08, h * 0.22, '#1b2631');
  rect(ctx, w * 0.90, h * 0.72, w * 0.08, h * 0.22, '#1b2631');
}

function drawTram(ctx, w, h) {
  // Tatra T3 rear, red/white Bratislava livery
  ellipse(ctx, w / 2, h - 4, w * 0.46, 6, 'rgba(0,0,0,0.3)');
  // body: cream upper, red lower band
  vgrad(ctx, w * 0.08, h * 0.04, w * 0.84, h * 0.88, [[0, '#f5f0e6'], [0.62, '#f5f0e6'], [0.62, '#c0392b'], [1, '#96281b']]);
  rr(ctx, w * 0.08, h * 0.04, w * 0.84, h * 0.88, 12); ctx.fill();
  // roof equipment
  fillRR(ctx, w * 0.30, 0, w * 0.40, h * 0.05, 3, '#7f8c8d');
  // rear window (large, dark)
  fillRR(ctx, w * 0.16, h * 0.10, w * 0.68, h * 0.30, 6, '#1c2833');
  fillRR(ctx, w * 0.19, h * 0.12, w * 0.62, h * 0.08, 4, 'rgba(174, 214, 241, 0.22)');
  // route number display
  fillRR(ctx, w * 0.38, h * 0.43, w * 0.24, h * 0.07, 3, '#152532');
  ctx.fillStyle = '#ffb347';
  ctx.font = `bold ${Math.round(h * 0.05)}px monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('7', w * 0.50, h * 0.465);
  // taillights
  circle(ctx, w * 0.17, h * 0.60, w * 0.045, '#ff4d4d');
  circle(ctx, w * 0.83, h * 0.60, w * 0.045, '#ff4d4d');
  circle(ctx, w * 0.17, h * 0.60, w * 0.02, '#ffb3b3');
  circle(ctx, w * 0.83, h * 0.60, w * 0.02, '#ffb3b3');
  // door seams + rubber skirt
  line(ctx, w * 0.5, h * 0.52, w * 0.5, h * 0.88, 'rgba(0,0,0,0.15)', 2);
  rect(ctx, w * 0.08, h * 0.90, w * 0.84, h * 0.06, '#1b2631');
  // wheels/bogies hint
  rect(ctx, w * 0.14, h * 0.94, w * 0.18, h * 0.05, '#0e151d');
  rect(ctx, w * 0.68, h * 0.94, w * 0.18, h * 0.05, '#0e151d');
}

function drawPerson(ctx, w, h, opts) {
  const { coat = '#8e44ad', pants = '#2c3e50', skin = '#f0c8a0', hair = '#5d4037', backpack = null, camera = false, hat = null, jog = false } = opts;
  ellipse(ctx, w / 2, h - 3, w * 0.38, 4, 'rgba(0,0,0,0.25)');
  const cx = w / 2;
  // legs
  if (jog) {
    line(ctx, cx - 3, h * 0.62, cx - w * 0.22, h * 0.95, pants, w * 0.13);
    line(ctx, cx + 3, h * 0.62, cx + w * 0.24, h * 0.86, pants, w * 0.13);
  } else {
    line(ctx, cx - 3, h * 0.62, cx - w * 0.14, h * 0.96, pants, w * 0.14);
    line(ctx, cx + 3, h * 0.62, cx + w * 0.14, h * 0.96, pants, w * 0.14);
  }
  // shoes
  ellipse(ctx, cx - w * 0.15, h * 0.97, w * 0.09, h * 0.025, '#1b2631');
  ellipse(ctx, cx + w * (jog ? 0.25 : 0.15), h * (jog ? 0.87 : 0.97), w * 0.09, h * 0.025, '#1b2631');
  // torso / coat
  vgrad(ctx, cx - w * 0.24, h * 0.30, w * 0.48, h * 0.36, [[0, coat], [1, shade(coat, -25)]]);
  rr(ctx, cx - w * 0.24, h * 0.30, w * 0.48, h * 0.36, w * 0.12); ctx.fill();
  // arms
  line(ctx, cx - w * 0.22, h * 0.36, cx - w * 0.30, h * 0.60, shade(coat, -15), w * 0.10);
  line(ctx, cx + w * 0.22, h * 0.36, cx + w * 0.30, h * 0.60, shade(coat, -15), w * 0.10);
  // backpack
  if (backpack) {
    fillRR(ctx, cx - w * 0.17, h * 0.32, w * 0.34, h * 0.28, 5, backpack);
    rect(ctx, cx - w * 0.17, h * 0.44, w * 0.34, h * 0.03, shade(backpack, -30));
  }
  // head
  circle(ctx, cx, h * 0.20, w * 0.17, skin);
  // hair
  ctx.beginPath(); ctx.arc(cx, h * 0.185, w * 0.175, Math.PI * 1.05, Math.PI * 1.95); ctx.fillStyle = hair; ctx.fill();
  if (hat) { ellipse(ctx, cx, h * 0.13, w * 0.20, h * 0.045, hat); fillRR(ctx, cx - w * 0.12, h * 0.07, w * 0.24, h * 0.07, 4, hat); }
  // camera raised (tourist)
  if (camera) {
    fillRR(ctx, cx + w * 0.16, h * 0.26, w * 0.20, h * 0.10, 2, '#2c3e50');
    circle(ctx, cx + w * 0.26, h * 0.31, w * 0.045, '#5dade2');
    line(ctx, cx + w * 0.20, h * 0.36, cx + w * 0.10, h * 0.44, skin, w * 0.06);
  }
}

function drawScooter(ctx, w, h) {
  // e-scooter rider, rear view
  ellipse(ctx, w / 2, h - 3, w * 0.4, 4, 'rgba(0,0,0,0.25)');
  const cx = w / 2;
  // scooter deck + wheel
  rect(ctx, cx - w * 0.05, h * 0.82, w * 0.10, h * 0.14, '#f39c12');
  circle(ctx, cx, h * 0.95, w * 0.07, '#1b2631');
  line(ctx, cx, h * 0.82, cx, h * 0.55, '#95a5a6', w * 0.05); // stem
  // rider legs
  line(ctx, cx - 2, h * 0.55, cx - w * 0.12, h * 0.84, '#2c3e50', w * 0.12);
  line(ctx, cx + 2, h * 0.55, cx + w * 0.12, h * 0.84, '#2c3e50', w * 0.12);
  // torso (hi-vis vest)
  vgrad(ctx, cx - w * 0.20, h * 0.28, w * 0.40, h * 0.30, [[0, '#f7dc6f'], [1, '#f4d03f']]);
  rr(ctx, cx - w * 0.20, h * 0.28, w * 0.40, h * 0.30, 6); ctx.fill();
  rect(ctx, cx - w * 0.20, h * 0.38, w * 0.40, h * 0.04, '#e67e22'); // vest stripe
  // arms to handlebar
  line(ctx, cx - w * 0.18, h * 0.32, cx - w * 0.16, h * 0.52, '#f7dc6f', w * 0.08);
  line(ctx, cx + w * 0.18, h * 0.32, cx + w * 0.16, h * 0.52, '#f7dc6f', w * 0.08);
  // head + helmet
  circle(ctx, cx, h * 0.18, w * 0.15, '#f0c8a0');
  ctx.beginPath(); ctx.arc(cx, h * 0.16, w * 0.16, Math.PI, Math.PI * 2); ctx.fillStyle = '#e74c3c'; ctx.fill();
  rect(ctx, cx - w * 0.16, h * 0.15, w * 0.32, h * 0.03, '#c0392b');
}

function drawDog(ctx, w, h) {
  ellipse(ctx, w / 2, h - 2, w * 0.4, 3, 'rgba(0,0,0,0.25)');
  const cx = w / 2;
  // body
  ellipse(ctx, cx, h * 0.55, w * 0.30, h * 0.30, '#a9746e');
  // legs
  rect(ctx, cx - w * 0.22, h * 0.70, w * 0.08, h * 0.26, '#96655f');
  rect(ctx, cx + w * 0.14, h * 0.70, w * 0.08, h * 0.26, '#96655f');
  // tail
  line(ctx, cx, h * 0.40, cx + w * 0.05, h * 0.18, '#a9746e', w * 0.07);
  // head
  circle(ctx, cx, h * 0.28, w * 0.17, '#b97f78');
  // ears
  ellipse(ctx, cx - w * 0.13, h * 0.18, w * 0.06, h * 0.09, '#96655f');
  ellipse(ctx, cx + w * 0.13, h * 0.18, w * 0.06, h * 0.09, '#96655f');
  // collar
  rect(ctx, cx - w * 0.14, h * 0.40, w * 0.28, h * 0.05, '#e74c3c');
}

function drawDuck(ctx, w, h) {
  ellipse(ctx, w / 2, h - 2, w * 0.42, 3, 'rgba(0,0,0,0.2)');
  ellipse(ctx, w / 2, h * 0.62, w * 0.34, h * 0.28, '#f5f0e6'); // body
  circle(ctx, w * 0.50, h * 0.30, w * 0.16, '#2e8b57'); // head (mallard green)
  poly(ctx, [[w * 0.62, h * 0.28], [w * 0.80, h * 0.32], [w * 0.62, h * 0.36]], '#f1c40f'); // beak
  rect(ctx, w * 0.30, h * 0.55, w * 0.40, h * 0.06, '#8b5a2b'); // wing hint
}

function drawBarrier(ctx, w, h) {
  // red/white striped construction barrier
  rect(ctx, w * 0.06, h * 0.30, w * 0.05, h * 0.65, '#7f8c8d');
  rect(ctx, w * 0.89, h * 0.30, w * 0.05, h * 0.65, '#7f8c8d');
  const by = h * 0.18, bh = h * 0.28;
  rect(ctx, 0, by, w, bh, '#ecf0f1');
  ctx.save();
  ctx.beginPath(); ctx.rect(0, by, w, bh); ctx.clip();
  for (let i = -2; i < 8; i++) {
    poly(ctx, [[i * w * 0.18, by + bh], [i * w * 0.18 + w * 0.09, by + bh], [i * w * 0.18 + w * 0.09 + bh, by], [i * w * 0.18 + bh, by]], '#e74c3c');
  }
  ctx.restore();
  // lamp on top
  circle(ctx, w * 0.5, by - h * 0.05, w * 0.035, '#f1c40f');
}

function drawCone(ctx, w, h) {
  ellipse(ctx, w / 2, h - 2, w * 0.45, 3, 'rgba(0,0,0,0.25)');
  poly(ctx, [[w * 0.5, h * 0.05], [w * 0.85, h * 0.92], [w * 0.15, h * 0.92]], '#e67e22');
  rect(ctx, w * 0.22, h * 0.55, w * 0.56, h * 0.12, '#ecf0f1');
  fillRR(ctx, w * 0.08, h * 0.88, w * 0.84, h * 0.10, 2, '#d35400');
}

// ---- pickups -----------------------------------------------------------------

function drawHalusky(ctx, w, h) {
  // bowl of bryndzové halušky with bacon bits
  ellipse(ctx, w / 2, h * 0.78, w * 0.42, h * 0.14, 'rgba(0,0,0,0.2)');
  // dumplings
  circle(ctx, w * 0.36, h * 0.42, w * 0.13, '#f5e6c8');
  circle(ctx, w * 0.55, h * 0.36, w * 0.14, '#f0ddb8');
  circle(ctx, w * 0.66, h * 0.48, w * 0.12, '#f5e6c8');
  circle(ctx, w * 0.45, h * 0.52, w * 0.13, '#eed9b0');
  // bryndza drizzle
  ctx.beginPath(); ctx.moveTo(w * 0.28, h * 0.44);
  ctx.quadraticCurveTo(w * 0.5, h * 0.30, w * 0.74, h * 0.46);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = w * 0.05; ctx.stroke();
  // bacon bits
  rect(ctx, w * 0.40, h * 0.30, w * 0.07, h * 0.05, '#b03a2e');
  rect(ctx, w * 0.60, h * 0.40, w * 0.06, h * 0.05, '#b03a2e');
  rect(ctx, w * 0.50, h * 0.46, w * 0.06, h * 0.04, '#922b21');
  // bowl
  ctx.beginPath();
  ctx.moveTo(w * 0.12, h * 0.55);
  ctx.quadraticCurveTo(w * 0.5, h * 1.05, w * 0.88, h * 0.55);
  ctx.closePath();
  vgrad(ctx, 0, h * 0.55, w, h * 0.45, [[0, '#5dade2'], [1, '#2e86c1']]);
  ctx.fill();
  ellipse(ctx, w / 2, h * 0.55, w * 0.38, h * 0.07, '#aed6f1');
}

function drawMagnet(ctx, w, h) {
  // fridge magnet with Slovak flag colors
  fillRR(ctx, w * 0.12, h * 0.12, w * 0.76, h * 0.76, w * 0.14, '#ffffff');
  rect(ctx, w * 0.12, h * 0.12, w * 0.76, h * 0.25, '#ffffff');
  rect(ctx, w * 0.12, h * 0.37, w * 0.76, h * 0.25, '#0b4ea2');
  rect(ctx, w * 0.12, h * 0.62, w * 0.76, h * 0.26, '#ee1c25');
  // little mountain crest
  poly(ctx, [[w * 0.30, h * 0.62], [w * 0.42, h * 0.44], [w * 0.50, h * 0.54], [w * 0.58, h * 0.42], [w * 0.72, h * 0.62]], '#ffffff');
  ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 2;
  rr(ctx, w * 0.12, h * 0.12, w * 0.76, h * 0.76, w * 0.14); ctx.stroke();
}

function drawSlivovica(ctx, w, h) {
  // shot glass of slivovica
  ellipse(ctx, w / 2, h * 0.94, w * 0.30, h * 0.05, 'rgba(0,0,0,0.2)');
  poly(ctx, [[w * 0.28, h * 0.20], [w * 0.72, h * 0.20], [w * 0.64, h * 0.90], [w * 0.36, h * 0.90]], 'rgba(174, 214, 241, 0.35)');
  poly(ctx, [[w * 0.31, h * 0.42], [w * 0.69, h * 0.42], [w * 0.64, h * 0.88], [w * 0.36, h * 0.88]], '#e67e22');
  poly(ctx, [[w * 0.31, h * 0.42], [w * 0.69, h * 0.42], [w * 0.68, h * 0.50], [w * 0.32, h * 0.50]], '#f5b041');
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(w * 0.28, h * 0.20); ctx.lineTo(w * 0.36, h * 0.90); ctx.stroke();
  // plum garnish
  circle(ctx, w * 0.74, h * 0.16, w * 0.09, '#7d3c98');
  line(ctx, w * 0.74, h * 0.08, w * 0.78, h * 0.02, '#7d3c98', 2);
}

// ---- landmarks -----------------------------------------------------------------

function drawCastle(ctx, w, h) {
  // Bratislava Castle: white block, 4 corner towers, on green hill
  // hill
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.quadraticCurveTo(w * 0.5, h * 0.55, w, h);
  ctx.closePath();
  vgrad(ctx, 0, h * 0.6, w, h * 0.4, [[0, '#1e8449'], [1, '#145a32']]);
  ctx.fill();
  const by = h * 0.30, bh = h * 0.32, bx = w * 0.18, bw = w * 0.64;
  // main block
  rect(ctx, bx, by, bw, bh, '#f4f1ea');
  rect(ctx, bx, by + bh * 0.8, bw, bh * 0.2, '#e5e0d5');
  // roof
  poly(ctx, [[bx - w * 0.02, by], [bx + bw + w * 0.02, by], [bx + bw - w * 0.03, by - h * 0.07], [bx + w * 0.03, by - h * 0.07]], '#b03a2e');
  // corner towers
  for (const tx of [bx - w * 0.035, bx + bw - w * 0.045]) {
    rect(ctx, tx, by - h * 0.10, w * 0.08, bh + h * 0.10, '#f4f1ea');
    poly(ctx, [[tx - w * 0.012, by - h * 0.10], [tx + w * 0.092, by - h * 0.10], [tx + w * 0.04, by - h * 0.19]], '#b03a2e');
    // windows
    rect(ctx, tx + w * 0.025, by - h * 0.02, w * 0.03, h * 0.05, '#5d6d7e');
  }
  // windows row
  for (let i = 0; i < 7; i++) {
    rect(ctx, bx + bw * (0.08 + i * 0.13), by + bh * 0.25, bw * 0.05, bh * 0.22, '#5d6d7e');
  }
  // gate
  fillRR(ctx, w * 0.47, by + bh * 0.55, w * 0.06, bh * 0.45, 3, '#4a235a');
  // flag on roof
  line(ctx, w * 0.5, by - h * 0.07, w * 0.5, by - h * 0.20, '#7f8c8d', 2);
  rect(ctx, w * 0.5, by - h * 0.20, w * 0.05, h * 0.035, '#ffffff');
  rect(ctx, w * 0.5, by - h * 0.165, w * 0.05, h * 0.035, '#0b4ea2');
  rect(ctx, w * 0.5, by - h * 0.13, w * 0.05, h * 0.035, '#ee1c25');
}

function drawCathedral(ctx, w, h) {
  // St. Martin's Cathedral: gothic body + tall spire with golden crown
  const cx = w * 0.5;
  // body
  rect(ctx, w * 0.18, h * 0.62, w * 0.64, h * 0.34, '#d9d2c5');
  poly(ctx, [[w * 0.14, h * 0.62], [w * 0.86, h * 0.62], [w * 0.5, h * 0.50]], '#7b8a97');
  // side towers
  rect(ctx, w * 0.14, h * 0.52, w * 0.10, h * 0.44, '#cfc8ba');
  rect(ctx, w * 0.76, h * 0.52, w * 0.10, h * 0.44, '#cfc8ba');
  poly(ctx, [[w * 0.12, h * 0.52], [w * 0.26, h * 0.52], [w * 0.19, h * 0.44]], '#5d6d7e');
  poly(ctx, [[w * 0.74, h * 0.52], [w * 0.88, h * 0.52], [w * 0.81, h * 0.44]], '#5d6d7e');
  // main spire
  rect(ctx, cx - w * 0.07, h * 0.18, w * 0.14, h * 0.50, '#d9d2c5');
  poly(ctx, [[cx - w * 0.09, h * 0.18], [cx + w * 0.09, h * 0.18], [cx, h * 0.02]], '#4a5b6a');
  // golden crown on top
  const cy = h * 0.035;
  poly(ctx, [[cx - w * 0.035, cy], [cx - w * 0.035, cy - h * 0.025], [cx - w * 0.018, cy - h * 0.008], [cx, cy - h * 0.03], [cx + w * 0.018, cy - h * 0.008], [cx + w * 0.035, cy - h * 0.025], [cx + w * 0.035, cy]], '#f1c40f');
  // windows
  for (const wx of [0.30, 0.44, 0.58, 0.70]) {
    fillRR(ctx, w * wx, h * 0.70, w * 0.05, h * 0.14, 3, '#4a5b6a');
  }
  fillRR(ctx, cx - w * 0.03, h * 0.26, w * 0.06, h * 0.10, 3, '#4a5b6a');
  // door
  fillRR(ctx, cx - w * 0.05, h * 0.80, w * 0.10, h * 0.16, 4, '#5d4037');
}

function drawMichaelsGate(ctx, w, h) {
  // Michael's Gate: white tower, green onion dome, St. Michael statue
  const cx = w * 0.5;
  rect(ctx, w * 0.30, h * 0.30, w * 0.40, h * 0.66, '#f0ece1');
  rect(ctx, w * 0.30, h * 0.30, w * 0.40, h * 0.04, '#e0d9c8');
  // gate arch
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.10, h * 0.96);
  ctx.lineTo(cx - w * 0.10, h * 0.78);
  ctx.arc(cx, h * 0.78, w * 0.10, Math.PI, 0);
  ctx.lineTo(cx + w * 0.10, h * 0.96);
  ctx.closePath();
  ctx.fillStyle = '#4a4a4a'; ctx.fill();
  // windows
  fillRR(ctx, cx - w * 0.05, h * 0.40, w * 0.10, h * 0.10, 3, '#5d6d7e');
  fillRR(ctx, cx - w * 0.05, h * 0.56, w * 0.10, h * 0.10, 3, '#5d6d7e');
  // green baroque roof
  ctx.beginPath();
  ctx.moveTo(w * 0.26, h * 0.30);
  ctx.quadraticCurveTo(cx, h * 0.02, w * 0.74, h * 0.30);
  ctx.closePath();
  vgrad(ctx, 0, 0, w, h * 0.32, [[0, '#48a999'], [1, '#2e7d6b']]);
  ctx.fill();
  // golden ball + statue
  circle(ctx, cx, h * 0.075, w * 0.035, '#f1c40f');
  line(ctx, cx, h * 0.075, cx, h * 0.015, '#f1c40f', 3);
  circle(ctx, cx, h * 0.02, w * 0.02, '#f1c40f'); // St. Michael hint
  // clock
  circle(ctx, cx, h * 0.36, w * 0.045, '#ffffff');
  circle(ctx, cx, h * 0.36, w * 0.038, '#f8f9f9');
  line(ctx, cx, h * 0.36, cx, h * 0.335, '#2c3e50', 2);
  line(ctx, cx, h * 0.36, cx + w * 0.02, h * 0.36, '#2c3e50', 2);
}

function drawBlueChurch(ctx, w, h) {
  // Blue Church (St. Elizabeth): pastel blue art nouveau
  const cx = w * 0.5;
  // body
  vgrad(ctx, w * 0.20, h * 0.45, w * 0.60, h * 0.50, [[0, '#aed6f1'], [1, '#85c1e9']]);
  rr(ctx, w * 0.20, h * 0.45, w * 0.60, h * 0.50, 8); ctx.fill();
  // roof (blue glazed tiles)
  poly(ctx, [[w * 0.16, h * 0.45], [w * 0.84, h * 0.45], [w * 0.70, h * 0.30], [w * 0.30, h * 0.30]], '#2e86c1');
  // tower
  rect(ctx, cx - w * 0.07, h * 0.12, w * 0.14, h * 0.88 - h * 0.12, '#aed6f1');
  // onion dome
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.09, h * 0.14);
  ctx.quadraticCurveTo(cx, h * 0.14 - h * 0.16, cx + w * 0.09, h * 0.14);
  ctx.closePath();
  ctx.fillStyle = '#2e86c1'; ctx.fill();
  line(ctx, cx, h * 0.02, cx, h * 0.10, '#f1c40f', 2);
  circle(ctx, cx, h * 0.02, w * 0.015, '#f1c40f');
  // arched door + windows
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.05, h * 0.95); ctx.lineTo(cx - w * 0.05, h * 0.80);
  ctx.arc(cx, h * 0.80, w * 0.05, Math.PI, 0); ctx.lineTo(cx + w * 0.05, h * 0.95);
  ctx.closePath(); ctx.fillStyle = '#1b4f72'; ctx.fill();
  for (const wx of [0.30, 0.66]) {
    ctx.beginPath();
    ctx.moveTo(w * wx, h * 0.85); ctx.lineTo(w * wx, h * 0.62);
    ctx.arc(w * wx + w * 0.035, h * 0.62, w * 0.035, Math.PI, 0);
    ctx.lineTo(w * wx + w * 0.07, h * 0.85);
    ctx.closePath(); ctx.fillStyle = '#1b4f72'; ctx.fill();
  }
  // decorative mosaic band
  rect(ctx, w * 0.20, h * 0.50, w * 0.60, h * 0.03, '#f1c40f');
}

function drawUfoBridge(ctx, w, h) {
  // Most SNP: single pylon arch with the UFO saucer deck
  const cx = w * 0.5;
  // bridge deck
  rect(ctx, 0, h * 0.78, w, h * 0.06, '#95a5a6');
  rect(ctx, 0, h * 0.84, w, h * 0.03, '#7f8c8d');
  // cables
  ctx.strokeStyle = 'rgba(149,165,166,0.7)'; ctx.lineWidth = 1.5;
  for (let i = 1; i < 6; i++) {
    line(ctx, cx, h * 0.30, w * (0.08 * i), h * 0.78, 'rgba(149,165,166,0.55)', 1.5);
    line(ctx, cx, h * 0.30, w * (1 - 0.08 * i), h * 0.78, 'rgba(149,165,166,0.55)', 1.5);
  }
  // pylon (asymmetric arch)
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.03, h * 0.80);
  ctx.quadraticCurveTo(cx - w * 0.10, h * 0.30, cx + w * 0.02, h * 0.10);
  ctx.lineTo(cx + w * 0.07, h * 0.12);
  ctx.quadraticCurveTo(cx - w * 0.02, h * 0.34, cx + w * 0.03, h * 0.80);
  ctx.closePath();
  vgrad(ctx, 0, 0, w, h, [[0, '#b0bec5'], [1, '#78909c']]);
  ctx.fill();
  // UFO saucer
  ellipse(ctx, cx + w * 0.045, h * 0.16, w * 0.11, h * 0.045, '#90a4ae');
  ellipse(ctx, cx + w * 0.045, h * 0.145, w * 0.07, h * 0.03, '#cfd8dc');
  ellipse(ctx, cx + w * 0.045, h * 0.135, w * 0.04, h * 0.018, '#eceff1');
  rect(ctx, cx + w * 0.02, h * 0.19, w * 0.05, h * 0.02, '#546e7a');
  // restaurant windows glow
  ellipse(ctx, cx + w * 0.045, h * 0.155, w * 0.085, h * 0.012, 'rgba(255, 213, 79, 0.5)');
}

function drawSlavin(ctx, w, h) {
  // Slavín: tall white obelisk, soldier statue with flag on top
  const cx = w * 0.5;
  // base
  poly(ctx, [[cx - w * 0.30, h], [cx + w * 0.30, h], [cx + w * 0.20, h * 0.88], [cx - w * 0.20, h * 0.88]], '#cfd8dc');
  // obelisk
  poly(ctx, [[cx - w * 0.10, h * 0.88], [cx + w * 0.10, h * 0.88], [cx + w * 0.05, h * 0.16], [cx - w * 0.05, h * 0.16]], '#eceff1');
  poly(ctx, [[cx + w * 0.02, h * 0.88], [cx + w * 0.10, h * 0.88], [cx + w * 0.05, h * 0.16], [cx + w * 0.02, h * 0.16]], '#cfd8dc');
  // soldier statue (simplified silhouette) with raised flag
  const sy = h * 0.16;
  circle(ctx, cx, sy - h * 0.045, w * 0.035, '#90a4ae'); // head
  poly(ctx, [[cx - w * 0.045, sy], [cx + w * 0.045, sy], [cx + w * 0.03, sy - h * 0.04], [cx - w * 0.03, sy - h * 0.04]], '#90a4ae'); // body
  line(ctx, cx + w * 0.03, sy - h * 0.03, cx + w * 0.10, sy - h * 0.12, '#90a4ae', 3); // arm with flag
  poly(ctx, [[cx + w * 0.10, sy - h * 0.12], [cx + w * 0.10, sy - h * 0.05], [cx + w * 0.17, sy - h * 0.07], [cx + w * 0.17, sy - h * 0.13]], '#b03a2e'); // flag
  // columns at base
  for (const dx of [-0.24, -0.14, 0.14, 0.24]) {
    rect(ctx, cx + w * dx - w * 0.015, h * 0.88, w * 0.03, h * 0.12, '#eceff1');
  }
}

function drawKamzik(ctx, w, h) {
  // Kamzík TV tower: concrete shaft, saucer restaurant, antenna
  const cx = w * 0.5;
  poly(ctx, [[cx - w * 0.06, h], [cx + w * 0.06, h], [cx + w * 0.035, h * 0.30], [cx - w * 0.035, h * 0.30]], '#b0bec5');
  poly(ctx, [[cx + w * 0.01, h], [cx + w * 0.06, h], [cx + w * 0.035, h * 0.30], [cx + w * 0.01, h * 0.30]], '#90a4ae');
  // saucer
  ellipse(ctx, cx, h * 0.26, w * 0.16, h * 0.045, '#cfd8dc');
  ellipse(ctx, cx, h * 0.235, w * 0.11, h * 0.035, '#eceff1');
  rect(ctx, cx - w * 0.10, h * 0.26, w * 0.20, h * 0.025, '#78909c');
  // upper deck + antenna
  rect(ctx, cx - w * 0.02, h * 0.10, w * 0.04, h * 0.14, '#b0bec5');
  ellipse(ctx, cx, h * 0.10, w * 0.06, h * 0.02, '#cfd8dc');
  line(ctx, cx, h * 0.10, cx, 0, '#90a4ae', 3);
  circle(ctx, cx, h * 0.02, w * 0.012, '#e74c3c'); // aviation light
}

function drawPanelak(ctx, w, h, base = '#b8b2a7', lit = '#ffd97a') {
  // communist-era panel apartment block
  rect(ctx, 0, h * 0.08, w, h * 0.88, base);
  rect(ctx, 0, h * 0.08, w, h * 0.03, shade(base, -20));
  // window grid
  const cols = 10, rows = 6;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = w * (0.04 + c * 0.095), wy = h * (0.16 + r * 0.13);
      const isLit = ((r * 7 + c * 13) % 5) === 0;
      rect(ctx, wx, wy, w * 0.055, h * 0.08, isLit ? lit : '#5d6d7e');
      if (!isLit) rect(ctx, wx, wy, w * 0.055, h * 0.03, 'rgba(174,214,241,0.25)');
    }
  }
  // balconies
  for (let r = 0; r < rows; r++) {
    rect(ctx, 0, h * (0.25 + r * 0.13), w, h * 0.012, shade(base, -12));
  }
  // entrance
  rect(ctx, w * 0.46, h * 0.82, w * 0.08, h * 0.14, shade(base, -35));
}

function drawDevin(ctx, w, h) {
  // Devín Castle ruin: stone walls on a rock cliff above the confluence
  // rock
  poly(ctx, [[0, h], [w * 0.10, h * 0.55], [w * 0.30, h * 0.42], [w * 0.55, h * 0.48], [w * 0.80, h * 0.38], [w, h * 0.60], [w, h]], '#6e5d4e');
  poly(ctx, [[0, h], [w * 0.10, h * 0.55], [w * 0.30, h * 0.42], [w * 0.40, h * 0.60], [w * 0.25, h]], '#5d4e40');
  // ruined walls (crenellated)
  const wy = h * 0.30;
  rect(ctx, w * 0.22, wy, w * 0.56, h * 0.16, '#a89a8a');
  for (let i = 0; i < 7; i++) {
    if (i === 3) continue; // gap = ruin
    rect(ctx, w * (0.22 + i * 0.08), wy - h * 0.05, w * 0.05, h * 0.05, '#a89a8a');
  }
  // tower stump
  rect(ctx, w * 0.62, h * 0.12, w * 0.12, h * 0.34, '#b5a797');
  for (let i = 0; i < 2; i++) rect(ctx, w * (0.62 + i * 0.07), h * 0.08, w * 0.04, h * 0.04, '#b5a797');
  // window holes
  rect(ctx, w * 0.30, wy + h * 0.05, w * 0.04, h * 0.07, '#4a4038');
  rect(ctx, w * 0.66, h * 0.20, w * 0.04, h * 0.08, '#4a4038');
  // grass on rock
  poly(ctx, [[w * 0.10, h * 0.55], [w * 0.30, h * 0.42], [w * 0.34, h * 0.50], [w * 0.14, h * 0.62]], '#1e8449');
}

function drawDanubiana(ctx, w, h) {
  // Danubiana museum: white modern building with dome on the water
  ellipse(ctx, w * 0.5, h * 0.92, w * 0.55, h * 0.08, 'rgba(46, 134, 193, 0.55)'); // water
  rect(ctx, w * 0.20, h * 0.55, w * 0.60, h * 0.30, '#f8f9f9');
  // dome
  ctx.beginPath(); ctx.arc(w * 0.5, h * 0.55, w * 0.16, Math.PI, 0); ctx.fillStyle = '#ecf0f1'; ctx.fill();
  line(ctx, w * 0.5, h * 0.39, w * 0.5, h * 0.30, '#95a5a6', 2);
  // glass front
  rect(ctx, w * 0.30, h * 0.62, w * 0.40, h * 0.20, '#aed6f1');
  for (let i = 1; i < 5; i++) line(ctx, w * (0.30 + i * 0.08), h * 0.62, w * (0.30 + i * 0.08), h * 0.82, '#5dade2', 1);
  // side wings
  rect(ctx, w * 0.10, h * 0.66, w * 0.10, h * 0.19, '#f8f9f9');
  rect(ctx, w * 0.80, h * 0.66, w * 0.10, h * 0.19, '#f8f9f9');
}

function drawEurovea(ctx, w, h) {
  // modern riverside glass offices
  vgrad(ctx, w * 0.10, h * 0.10, w * 0.36, h * 0.86, [[0, '#5dade2'], [1, '#2e86c1']]);
  ctx.fillRect(w * 0.10, h * 0.10, w * 0.36, h * 0.86);
  vgrad(ctx, w * 0.52, h * 0.30, w * 0.38, h * 0.66, [[0, '#85c1e9'], [1, '#3498db']]);
  ctx.fillRect(w * 0.52, h * 0.30, w * 0.38, h * 0.66);
  // window mullions
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) {
    line(ctx, w * (0.10 + i * 0.072), h * 0.10, w * (0.10 + i * 0.072), h * 0.96, 'rgba(255,255,255,0.3)', 1);
    line(ctx, w * (0.52 + i * 0.076), h * 0.30, w * (0.52 + i * 0.076), h * 0.96, 'rgba(255,255,255,0.3)', 1);
  }
  for (let r = 1; r < 8; r++) {
    line(ctx, w * 0.10, h * (0.10 + r * 0.107), w * 0.46, h * (0.10 + r * 0.107), 'rgba(255,255,255,0.25)', 1);
    line(ctx, w * 0.52, h * (0.30 + r * 0.0825), w * 0.90, h * (0.30 + r * 0.0825), 'rgba(255,255,255,0.25)', 1);
  }
  rect(ctx, w * 0.08, h * 0.94, w * 0.84, h * 0.04, '#7f8c8d');
}

function drawTownHall(ctx, w, h) {
  // Old Town Hall tower with colorful baroque top
  const cx = w * 0.5;
  rect(ctx, w * 0.32, h * 0.34, w * 0.36, h * 0.62, '#e8d9b5');
  // colorful upper section
  rect(ctx, w * 0.32, h * 0.22, w * 0.36, h * 0.12, '#c39bd3');
  // green roof
  poly(ctx, [[w * 0.28, h * 0.22], [w * 0.72, h * 0.22], [cx, h * 0.06]], '#48a999');
  circle(ctx, cx, h * 0.05, w * 0.02, '#f1c40f');
  // clock
  circle(ctx, cx, h * 0.30, w * 0.05, '#ffffff');
  line(ctx, cx, h * 0.30, cx, h * 0.27, '#2c3e50', 2);
  line(ctx, cx, h * 0.30, cx + w * 0.025, h * 0.31, '#2c3e50', 2);
  // windows + door
  fillRR(ctx, cx - w * 0.04, h * 0.42, w * 0.08, h * 0.10, 3, '#5d6d7e');
  fillRR(ctx, cx - w * 0.05, h * 0.78, w * 0.10, h * 0.18, 4, '#5d4037');
  // cannonball in wall (fun fact!)
  circle(ctx, w * 0.60, h * 0.60, w * 0.015, '#2c3e50');
}

function drawCumil(ctx, w, h) {
  // Čumil: bronze man peeking out of a manhole
  ellipse(ctx, w * 0.5, h * 0.88, w * 0.42, h * 0.10, '#4d5656'); // manhole
  ellipse(ctx, w * 0.5, h * 0.86, w * 0.34, h * 0.07, '#212f3c');
  // head + shoulders peeking out
  circle(ctx, w * 0.5, h * 0.52, w * 0.16, '#b9770e');
  ctx.beginPath(); ctx.arc(w * 0.5, h * 0.50, w * 0.165, Math.PI * 1.1, Math.PI * 1.9); ctx.fillStyle = '#9a6408'; ctx.fill();
  // hands on the rim
  circle(ctx, w * 0.30, h * 0.80, w * 0.06, '#b9770e');
  circle(ctx, w * 0.70, h * 0.80, w * 0.06, '#b9770e');
  // face hint (looking up)
  circle(ctx, w * 0.44, h * 0.50, w * 0.02, '#7e5109');
  circle(ctx, w * 0.56, h * 0.50, w * 0.02, '#7e5109');
}

function drawFountain(ctx, w, h) {
  // Roland fountain
  ellipse(ctx, w * 0.5, h * 0.90, w * 0.45, h * 0.08, '#95a5a6');
  ellipse(ctx, w * 0.5, h * 0.88, w * 0.38, h * 0.06, '#5dade2');
  rect(ctx, w * 0.46, h * 0.40, w * 0.08, h * 0.48, '#cfd8dc');
  // statue
  circle(ctx, w * 0.5, h * 0.30, w * 0.07, '#90a4ae');
  poly(ctx, [[w * 0.43, h * 0.42], [w * 0.57, h * 0.42], [w * 0.54, h * 0.32], [w * 0.46, h * 0.32]], '#90a4ae');
  line(ctx, w * 0.55, h * 0.34, w * 0.66, h * 0.24, '#90a4ae', 3); // raised arm
  // water jets
  ctx.strokeStyle = 'rgba(174, 214, 241, 0.8)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.24); ctx.quadraticCurveTo(w * 0.30, h * 0.30, w * 0.22, h * 0.84); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.24); ctx.quadraticCurveTo(w * 0.70, h * 0.30, w * 0.78, h * 0.84); ctx.stroke();
}

function drawTree(ctx, w, h, kind) {
  const cx = w * 0.5;
  if (kind === 'pine') {
    rect(ctx, cx - w * 0.05, h * 0.70, w * 0.10, h * 0.30, '#6e2c00');
    for (let i = 0; i < 3; i++) {
      const ty = h * (0.12 + i * 0.22), tw = w * (0.30 + i * 0.14);
      poly(ctx, [[cx, ty], [cx + tw, ty + h * 0.30], [cx - tw, ty + h * 0.30]], i % 2 ? '#1e8449' : '#146b3a');
    }
    return;
  }
  // trunk
  rect(ctx, cx - w * 0.06, h * 0.55, w * 0.12, h * 0.45, '#6e2c00');
  if (kind === 'poplar') {
    ellipse(ctx, cx, h * 0.32, w * 0.22, h * 0.34, '#1e8449');
    ellipse(ctx, cx - w * 0.05, h * 0.28, w * 0.14, h * 0.26, '#27ae60');
    return;
  }
  // round crown
  circle(ctx, cx, h * 0.30, w * 0.34, '#1e8449');
  circle(ctx, cx - w * 0.20, h * 0.40, w * 0.22, '#27ae60');
  circle(ctx, cx + w * 0.20, h * 0.38, w * 0.24, '#146b3a');
  circle(ctx, cx + w * 0.05, h * 0.18, w * 0.20, '#2ecc71');
}

function drawLamp(ctx, w, h) {
  const cx = w * 0.5;
  rect(ctx, cx - w * 0.05, h * 0.10, w * 0.10, h * 0.90, '#2c3e50');
  rect(ctx, cx - w * 0.16, h * 0.06, w * 0.32, h * 0.05, '#2c3e50');
  // lamp head
  fillRR(ctx, cx - w * 0.13, 0, w * 0.26, h * 0.07, 4, '#f4d03f');
  fillRR(ctx, cx - w * 0.10, h * 0.01, w * 0.20, h * 0.04, 3, '#fff3c4');
}

function drawTramStop(ctx, w, h) {
  const cx = w * 0.5;
  rect(ctx, cx - w * 0.04, h * 0.20, w * 0.08, h * 0.80, '#7f8c8d');
  // sign
  fillRR(ctx, cx - w * 0.42, 0, w * 0.84, h * 0.24, 5, '#0b4ea2');
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(h * 0.13)}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('DPB', cx, h * 0.12);
  // little tram icon
  fillRR(ctx, cx - w * 0.20, h * 0.26, w * 0.40, h * 0.10, 2, '#e74c3c');
}

function drawEurovelo(ctx, w, h) {
  // EuroVelo 6 route sign
  rect(ctx, w * 0.46, h * 0.30, w * 0.08, h * 0.70, '#7f8c8d');
  fillRR(ctx, 0, 0, w, h * 0.36, 6, '#1e8449');
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  rr(ctx, w * 0.05, h * 0.03, w * 0.90, h * 0.30, 5); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(h * 0.16)}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('6', w * 0.5, h * 0.14);
  ctx.font = `${Math.round(h * 0.07)}px sans-serif`;
  ctx.fillText('EUROVELO', w * 0.5, h * 0.27);
  // bike glyph
  circle(ctx, w * 0.30, h * 0.44, w * 0.07, 'none');
  ctx.strokeStyle = '#1e8449'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(w * 0.30, h * 0.46, w * 0.06, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(w * 0.62, h * 0.46, w * 0.06, 0, Math.PI * 2); ctx.stroke();
  line(ctx, w * 0.30, h * 0.46, w * 0.44, h * 0.46, '#1e8449', 2);
  line(ctx, w * 0.44, h * 0.46, w * 0.62, h * 0.46, '#1e8449', 2);
  line(ctx, w * 0.44, h * 0.46, w * 0.40, h * 0.38, '#1e8449', 2);
}

function drawBench(ctx, w, h) {
  rect(ctx, w * 0.08, h * 0.30, w * 0.84, h * 0.10, '#8b5a2b');
  rect(ctx, w * 0.08, h * 0.46, w * 0.84, h * 0.10, '#8b5a2b');
  rect(ctx, w * 0.08, h * 0.62, w * 0.84, h * 0.08, '#a9746e');
  rect(ctx, w * 0.14, h * 0.70, w * 0.06, h * 0.28, '#2c3e50');
  rect(ctx, w * 0.80, h * 0.70, w * 0.06, h * 0.28, '#2c3e50');
}

function drawBush(ctx, w, h) {
  ellipse(ctx, w * 0.5, h * 0.75, w * 0.48, h * 0.25, '#146b3a');
  circle(ctx, w * 0.30, h * 0.55, w * 0.22, '#1e8449');
  circle(ctx, w * 0.55, h * 0.45, w * 0.26, '#27ae60');
  circle(ctx, w * 0.75, h * 0.60, w * 0.18, '#1e8449');
}

function drawFlag(ctx, w, h) {
  rect(ctx, w * 0.14, 0, w * 0.07, h, '#7f8c8d');
  const fx = w * 0.21, fy = h * 0.04, fw = w * 0.66, fh = h * 0.40;
  rect(ctx, fx, fy, fw, fh / 3, '#ffffff');
  rect(ctx, fx, fy + fh / 3, fw, fh / 3, '#0b4ea2');
  rect(ctx, fx, fy + 2 * fh / 3, fw, fh / 3, '#ee1c25');
  // crest hint
  poly(ctx, [[fx + fw * 0.18, fy + fh * 0.66], [fx + fw * 0.30, fy + fh * 0.40], [fx + fw * 0.38, fy + fh * 0.55], [fx + fw * 0.46, fy + fh * 0.36], [fx + fw * 0.58, fy + fh * 0.66]], '#ffffff');
  rect(ctx, fx + fw * 0.30, fy + fh * 0.30, fw * 0.16, fh * 0.10, '#ee1c25');
}

function drawFacade(ctx, w, h, variant) {
  // row of attached baroque townhouses — lines the Old Town street
  const sections = variant === 2 ? 4 : 3;
  const palettes = variant === 2
    ? [['#f5e6c8', '#e8d5a8'], ['#f8d7da', '#e8b4b8'], ['#d6eaf8', '#aed6f1'], ['#fdebd0', '#f5cba7']]
    : [['#fdebd0', '#f5cba7'], ['#d5f5e3', '#a9dfbf'], ['#f8d7da', '#e8b4b8'], ['#e8daef', '#d2b4de']];
  const sw = w / sections;
  for (let i = 0; i < sections; i++) {
    const x = i * sw;
    const bh = h * (0.74 + 0.26 * (((i * 7 + variant * 3) % 3) / 2));
    const by = h - bh;
    const [c1, c2] = palettes[i % palettes.length];
    vgrad(ctx, x, by, sw, bh, [[0, c1], [1, c2]]);
    ctx.fillRect(x, by, sw, bh);
    // roof
    poly(ctx, [[x - 2, by], [x + sw + 2, by], [x + sw - 6, by - h * 0.07], [x + 6, by - h * 0.07]], i % 2 ? '#b03a2e' : '#7b8a97');
    // windows 2x3
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const wx = x + sw * (0.16 + c * 0.44);
        const wy = by + bh * (0.10 + r * 0.23);
        fillRR(ctx, wx, wy, sw * 0.22, bh * 0.15, 2, '#5d6d7e');
        rect(ctx, wx, wy, sw * 0.22, bh * 0.045, 'rgba(174,214,241,0.4)');
        // window box
        rect(ctx, wx - 2, wy + bh * 0.15, sw * 0.22 + 4, bh * 0.02, '#7d6608');
      }
    }
    // ground-floor shopfront
    rect(ctx, x + sw * 0.06, h - bh * 0.24, sw * 0.88, bh * 0.24, '#4a235a');
    rect(ctx, x + sw * 0.10, h - bh * 0.20, sw * 0.80, bh * 0.15, '#e8c86a');
    line(ctx, x + sw * 0.5, h - bh * 0.20, x + sw * 0.5, h - bh * 0.05, '#4a235a', 2);
    // facade separator
    rect(ctx, x, by, 2, bh, 'rgba(0,0,0,0.12)');
  }
}

function drawBillboard(ctx, w, h, variant) {
  // advertising billboard on two poles
  rect(ctx, w * 0.20, h * 0.62, w * 0.04, h * 0.38, '#5d6d7e');
  rect(ctx, w * 0.76, h * 0.62, w * 0.04, h * 0.38, '#5d6d7e');
  rect(ctx, 0, 0, w, h * 0.66, '#2c3e50');
  const ix = w * 0.03, iy = h * 0.04, iw = w * 0.94, ih = h * 0.58;
  if (variant === 'kofola') {
    vgrad(ctx, ix, iy, iw, ih, [[0, '#e74c3c'], [1, '#922b21']]);
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(h * 0.16)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('KOFOLA', w * 0.5, h * 0.26);
    ctx.font = `${Math.round(h * 0.07)}px sans-serif`;
    ctx.fillText('od 1960', w * 0.5, h * 0.40);
    // bottle
    fillRR(ctx, w * 0.44, h * 0.44, w * 0.12, h * 0.16, 4, '#6e2c00');
  } else if (variant === 'bryndza') {
    vgrad(ctx, ix, iy, iw, ih, [[0, '#f8f9f9'], [1, '#e5e8e8']]);
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = '#0b4ea2';
    ctx.font = `bold ${Math.round(h * 0.13)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('BRYNDZA', w * 0.5, h * 0.22);
    ctx.fillStyle = '#7d3c98';
    ctx.font = `${Math.round(h * 0.08)}px sans-serif`;
    ctx.fillText('pravá slovenská', w * 0.5, h * 0.36);
    circle(ctx, w * 0.5, h * 0.50, w * 0.07, '#f5e6c8');
  } else {
    vgrad(ctx, ix, iy, iw, ih, [[0, '#0b4ea2'], [1, '#072a5c']]);
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = '#ffd97a';
    ctx.font = `bold ${Math.round(h * 0.14)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('DPB', w * 0.5, h * 0.24);
    ctx.fillStyle = '#ffffff';
    ctx.font = `${Math.round(h * 0.075)}px sans-serif`;
    ctx.fillText('električkou po meste', w * 0.5, h * 0.40);
    fillRR(ctx, w * 0.38, h * 0.46, w * 0.24, h * 0.10, 3, '#e74c3c');
  }
}

// ---- helpers -------------------------------------------------------------------

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

// ---- sprite bank -----------------------------------------------------------------

/**
 * Builds every sprite once. Returns Map<name, def>.
 * def: { canvas, w, h, worldW, worldH, anchor, nightGlow? }
 * World sizes are in world units (200 = 1 meter). worldH defaults to
 * aspect-derived but can be set explicitly via opts.worldH.
 */
export function buildSprites() {
  const S = new Map();
  const def = (name, w, h, worldW, drawFn, opts = {}) => {
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    drawFn(ctx, w, h);
    S.set(name, {
      canvas, w, h, worldW,
      worldH: opts.worldH || worldW * (h / w),
      anchor: opts.anchor || 'bottom',
      nightGlow: opts.nightGlow || null,
    });
  };

  // vehicles (rear view)
  for (const [name, cols] of Object.entries(CAR_COLORS)) {
    def(`car-${name}`, 120, 84, 360, (ctx, w, h) => drawCar(ctx, w, h, cols), { worldH: 270, nightGlow: { color: '255,80,80', y: 0.45 } });
  }
  def('tram', 150, 230, 530, drawTram, { worldH: 800, nightGlow: { color: '255,80,80', y: 0.60 } });

  // people
  def('ped-tourist', 44, 88, 130, (ctx, w, h) => drawPerson(ctx, w, h, { coat: '#e67e22', backpack: '#c0392b', camera: true, hat: '#f1c40f' }), { worldH: 350 });
  def('ped-local', 44, 88, 130, (ctx, w, h) => drawPerson(ctx, w, h, { coat: '#2c3e50', pants: '#1b2631', hair: '#2c3e50' }), { worldH: 350 });
  def('ped-woman', 44, 88, 130, (ctx, w, h) => drawPerson(ctx, w, h, { coat: '#e84393', pants: '#636e72', hair: '#e17055', backpack: '#6c5ce7' }), { worldH: 350 });
  def('ped-kid', 36, 66, 100, (ctx, w, h) => drawPerson(ctx, w, h, { coat: '#00cec9', pants: '#0984e3', hair: '#fdcb6e' }), { worldH: 240 });
  def('jogger', 44, 88, 130, (ctx, w, h) => drawPerson(ctx, w, h, { coat: '#00b894', pants: '#2d3436', jog: true }), { worldH: 350 });
  def('scooter', 48, 96, 150, drawScooter, { worldH: 380, nightGlow: { color: '255,220,120', y: 0.3 } });
  def('dog', 44, 34, 110, drawDog, { worldH: 85 });
  def('duck', 34, 26, 80, drawDuck, { worldH: 60 });

  // road furniture obstacles
  def('barrier', 110, 64, 400, drawBarrier, { worldH: 230, nightGlow: { color: '255,200,60', y: 0.15 } });
  def('cone', 34, 44, 90, drawCone, { worldH: 150 });

  // pickups (floating, centered anchor) — slightly oversized for readability
  def('halusky', 52, 42, 130, drawHalusky, { anchor: 'center', worldH: 105 });
  def('magnet', 40, 40, 110, drawMagnet, { anchor: 'center', worldH: 110 });
  def('slivovica', 34, 50, 100, drawSlivovica, { anchor: 'center', worldH: 150 });

  // landmarks (stylized sizes — real ones would be absurd billboards)
  def('castle', 320, 210, 12000, drawCastle, { worldH: 7900 });
  def('cathedral', 170, 280, 2600, drawCathedral, { worldH: 4300 });
  def('michaels-gate', 130, 240, 1600, drawMichaelsGate, { worldH: 2950 });
  def('blue-church', 170, 190, 2000, drawBlueChurch, { worldH: 2200 });
  def('ufo-bridge', 280, 220, 9000, drawUfoBridge, { worldH: 7000, nightGlow: { color: '255,213,79', y: 0.16 } });
  def('slavin', 110, 280, 1800, drawSlavin, { worldH: 4600 });
  def('kamzik', 130, 300, 2200, drawKamzik, { worldH: 5100, nightGlow: { color: '255,60,60', y: 0.03 } });
  def('panelak-a', 280, 170, 9000, (ctx, w, h) => drawPanelak(ctx, w, h, '#b8b2a7'), { worldH: 5500 });
  def('panelak-b', 280, 170, 9000, (ctx, w, h) => drawPanelak(ctx, w, h, '#a9b7c6'), { worldH: 5500 });
  def('panelak-c', 280, 170, 9000, (ctx, w, h) => drawPanelak(ctx, w, h, '#c7b8a3'), { worldH: 5500 });
  def('devin', 280, 170, 8000, drawDevin, { worldH: 4900 });
  def('danubiana', 240, 150, 6000, drawDanubiana, { worldH: 3750 });
  def('eurovea', 220, 200, 5000, drawEurovea, { worldH: 4500 });
  def('town-hall', 130, 210, 1600, drawTownHall, { worldH: 2600 });
  def('cumil', 56, 44, 300, drawCumil, { worldH: 235 });
  def('fountain', 64, 96, 500, drawFountain, { worldH: 750 });

  // nature & street furniture
  def('tree-round', 90, 130, 1600, (ctx, w, h) => drawTree(ctx, w, h, 'round'), { worldH: 2300 });
  def('tree-poplar', 60, 160, 1000, (ctx, w, h) => drawTree(ctx, w, h, 'poplar'), { worldH: 2700 });
  def('tree-pine', 90, 150, 1400, (ctx, w, h) => drawTree(ctx, w, h, 'pine'), { worldH: 2300 });
  def('lamp', 36, 150, 120, drawLamp, { worldH: 1000, nightGlow: { color: '255,230,150', y: 0.04, r: 1.6 } });
  def('tram-stop', 44, 130, 200, drawTramStop, { worldH: 600 });
  def('eurovelo', 56, 66, 250, drawEurovelo, { worldH: 300 });
  def('bench', 76, 44, 400, drawBench, { worldH: 230 });
  def('bush', 64, 44, 500, drawBush, { worldH: 350 });
  def('flag', 44, 90, 200, drawFlag, { worldH: 400 });
  def('billboard-kofola', 170, 110, 2400, (ctx, w, h) => drawBillboard(ctx, w, h, 'kofola'), { worldH: 1550 });
  def('billboard-bryndza', 170, 110, 2400, (ctx, w, h) => drawBillboard(ctx, w, h, 'bryndza'), { worldH: 1550 });
  def('billboard-dpb', 170, 110, 2400, (ctx, w, h) => drawBillboard(ctx, w, h, 'dpb'), { worldH: 1550 });
  def('facade-1', 400, 160, 6000, (ctx, w, h) => drawFacade(ctx, w, h, 1), { worldH: 2200 });
  def('facade-2', 400, 160, 6000, (ctx, w, h) => drawFacade(ctx, w, h, 2), { worldH: 2200 });

  return S;
}

// ---- bike side-view thumbnails for the garage ------------------------------------

export function makeBikeThumb(bikeId, w = 144, h = 96) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const cx = w / 2, groundY = h * 0.82;
  const wheelR = h * 0.20;
  const rearX = cx - w * 0.28, frontX = cx + w * 0.28;

  const cfg = {
    city:   { frame: '#e74c3c', wheel: wheelR, basket: true,  drop: false, battery: false, thick: 5, gold: false },
    road:   { frame: '#2980b9', wheel: wheelR, basket: false, drop: true,  battery: false, thick: 4, gold: false },
    ebike:  { frame: '#27ae60', wheel: wheelR, basket: false, drop: false, battery: true,  thick: 6, gold: false },
    bmx:    { frame: '#f39c12', wheel: wheelR * 0.85, basket: false, drop: false, battery: false, thick: 5, gold: false, bmx: true },
    legend: { frame: '#f1c40f', wheel: wheelR, basket: false, drop: true,  battery: false, thick: 4, gold: true },
  }[bikeId] || { frame: '#e74c3c', wheel: wheelR, basket: false, drop: false, battery: false, thick: 5, gold: false };

  const r = cfg.wheel;
  const rearY = groundY - r, frontY = groundY - r;

  // wheels
  for (const wx of [rearX, frontX]) {
    ctx.beginPath(); ctx.arc(wx, groundY - r, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#2c3e50'; ctx.lineWidth = 4; ctx.stroke();
    ctx.beginPath(); ctx.arc(wx, groundY - r, r * 0.82, 0, Math.PI * 2);
    ctx.strokeStyle = '#95a5a6'; ctx.lineWidth = 1.5; ctx.stroke();
    // spokes
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      line(ctx, wx, groundY - r, wx + Math.cos(a) * r * 0.8, groundY - r + Math.sin(a) * r * 0.8, 'rgba(149,165,166,0.6)', 1);
    }
  }
  // frame
  const bbX = cx - w * 0.02, bbY = groundY - r * 0.55; // bottom bracket
  const seatX = cx - w * 0.16, seatY = groundY - r * 1.75;
  const headX = frontX - w * 0.02, headY = groundY - r * 1.55;
  ctx.strokeStyle = cfg.frame; ctx.lineWidth = cfg.thick; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rearX, rearY); ctx.lineTo(bbX, bbY); ctx.lineTo(seatX, seatY); ctx.lineTo(rearX, rearY); // rear triangle
  ctx.moveTo(seatX, seatY); ctx.lineTo(headX, headY); ctx.lineTo(bbX, bbY); // main triangle
  ctx.moveTo(headX, headY); ctx.lineTo(frontX, frontY); // fork
  ctx.stroke();
  // handlebar
  ctx.beginPath();
  if (cfg.drop) {
    ctx.moveTo(headX, headY); ctx.lineTo(headX + w * 0.06, headY - h * 0.02);
    ctx.quadraticCurveTo(headX + w * 0.10, headY + h * 0.04, headX + w * 0.07, headY + h * 0.08);
  } else if (cfg.bmx) {
    ctx.moveTo(headX, headY); ctx.lineTo(headX + w * 0.02, headY - h * 0.10);
    ctx.lineTo(headX + w * 0.10, headY - h * 0.10);
  } else {
    ctx.moveTo(headX, headY); ctx.lineTo(headX + w * 0.02, headY - h * 0.06);
    ctx.lineTo(headX + w * 0.09, headY - h * 0.05);
  }
  ctx.stroke();
  // seat
  line(ctx, seatX - w * 0.04, seatY - 2, seatX + w * 0.03, seatY - 2, '#2c3e50', 5);
  // pedals/crank
  circle(ctx, bbX, bbY, 4, '#2c3e50');
  line(ctx, bbX, bbY, bbX + w * 0.03, bbY + h * 0.05, '#95a5a6', 3);
  // battery (e-bike)
  if (cfg.battery) {
    fillRR(ctx, seatX + w * 0.01, seatY + h * 0.06, w * 0.14, h * 0.07, 3, '#2c3e50');
    rect(ctx, seatX + w * 0.03, seatY + h * 0.085, w * 0.10, h * 0.02, '#3ddc84');
  }
  // basket (city bike)
  if (cfg.basket) {
    ctx.strokeStyle = '#95a5a6'; ctx.lineWidth = 2;
    ctx.strokeRect(headX + w * 0.01, headY - h * 0.02, w * 0.10, h * 0.08);
    line(ctx, headX + w * 0.01, headY + h * 0.02, headX + w * 0.11, headY + h * 0.02, '#95a5a6', 1);
  }
  // gold sparkle for legend
  if (cfg.gold) {
    circle(ctx, cx + w * 0.30, h * 0.18, 3, '#fff3c4');
    circle(ctx, cx - w * 0.34, h * 0.30, 2, '#fff3c4');
    circle(ctx, cx + w * 0.36, h * 0.40, 2, '#ffe69c');
  }
  return canvas;
}
