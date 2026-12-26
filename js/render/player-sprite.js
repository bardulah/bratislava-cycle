// The player cyclist, drawn procedurally each frame (rear view) so it can
// lean, pedal, wheelie, hop and crash. DOM access only inside draw().

import { clamp, lerp, TAU } from '../core/utils.js';

const BIKE_STYLE = {
  city:   { frame: '#e74c3c', jersey: '#ecf0f1', helmet: '#f1c40f', pants: '#2c3e50' },
  road:   { frame: '#2980b9', jersey: '#fdedec', helmet: '#ffffff', pants: '#1b2631' },
  ebike:  { frame: '#27ae60', jersey: '#e8f8f5', helmet: '#2c3e50', pants: '#2c3e50' },
  bmx:    { frame: '#f39c12', jersey: '#fef9e7', helmet: '#e74c3c', pants: '#4a235a' },
  legend: { frame: '#f1c40f', jersey: '#ffffff', helmet: '#f1c40f', pants: '#7d6608', gold: true },
};

/**
 * Draw the cyclist from behind.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x,y      ground contact point (bottom center of bike)
 * @param {number} scale    pixel scale (1 = base size ~ 150px tall)
 * @param {object} st       state: {
 *   lean (-1..1), pedalPhase (rad), wheelie (0..1), hopY (px, negative up),
 *   crash (0..1 tumble), boosting (bool), braking (bool), bikeId, night (0..1),
 *   steer (-1..1 smoothed), speed01
 * }
 * @param {number} time     seconds
 */
export function drawPlayer(ctx, x, y, scale, st, time) {
  const style = BIKE_STYLE[st.bikeId] || BIKE_STYLE.city;
  const s = scale;
  const lean = clamp(st.lean || 0, -1, 1);
  const pedal = st.pedalPhase || 0;
  const wheelie = clamp(st.wheelie || 0, 0, 1);
  const crash = clamp(st.crash || 0, 0, 1);

  ctx.save();
  ctx.translate(x, y + (st.hopY || 0));

  // shadow (stays on ground when hopping)
  ctx.save();
  ctx.translate(0, -(st.hopY || 0));
  const shadowScale = 1 - clamp(-(st.hopY || 0) / (120 * s), 0, 0.6);
  ctx.globalAlpha = 0.3 * shadowScale;
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.ellipse(0, 0, 46 * s * shadowScale, 9 * s * shadowScale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // crash tumble: rotate & fall over
  if (crash > 0) {
    ctx.rotate(crash * 1.35 * (st.crashDir || 1));
    ctx.translate(crash * 30 * s * (st.crashDir || 1), -crash * 10 * s);
    ctx.globalAlpha = 1 - crash * 0.25;
  }

  // wheelie: pitch the whole bike back around the rear wheel contact
  const pitch = wheelie * 0.38 + (st.boosting ? 0.05 : 0);
  ctx.rotate(-pitch * 0.55 + lean * 0.10);

  const bob = Math.sin(pedal * 2) * 1.5 * s * (0.3 + (st.speed01 || 0));

  // ---- rear wheel ----
  const wheelR = 30 * s;
  const wheelY = -wheelR;
  ctx.fillStyle = '#1b2631';
  ctx.beginPath();
  ctx.ellipse(0, wheelY + bob * 0.3, wheelR * 0.42, wheelR, 0, 0, TAU);
  ctx.fill();
  // tire tread highlight
  ctx.strokeStyle = '#2c3e50';
  ctx.lineWidth = 3 * s;
  ctx.beginPath();
  ctx.ellipse(0, wheelY + bob * 0.3, wheelR * 0.42, wheelR, 0, 0, TAU);
  ctx.stroke();
  // hub
  ctx.fillStyle = '#95a5a6';
  ctx.beginPath();
  ctx.arc(0, wheelY + bob * 0.3, 4 * s, 0, TAU);
  ctx.fill();
  // spinning spoke blur
  ctx.strokeStyle = 'rgba(149,165,166,0.5)';
  ctx.lineWidth = 1.5 * s;
  const spokeA = pedal * 3;
  for (let i = 0; i < 3; i++) {
    const a = spokeA + (i / 3) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * wheelR * 0.36, wheelY + bob * 0.3 + Math.sin(a) * wheelR * 0.9);
    ctx.lineTo(-Math.cos(a) * wheelR * 0.36, wheelY + bob * 0.3 - Math.sin(a) * wheelR * 0.9);
    ctx.stroke();
  }

  // ---- frame hints: seat stays + rack ----
  ctx.strokeStyle = style.frame;
  ctx.lineWidth = 4 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10 * s, wheelY - 6 * s);
  ctx.lineTo(-6 * s, -58 * s + bob);
  ctx.moveTo(10 * s, wheelY - 6 * s);
  ctx.lineTo(6 * s, -58 * s + bob);
  ctx.stroke();
  // rear light (night)
  if (st.night > 0.3) {
    ctx.globalAlpha = st.night;
    ctx.fillStyle = '#ff4d4d';
    ctx.beginPath();
    ctx.arc(0, -50 * s + bob, 3 * s, 0, TAU);
    ctx.fill();
    const g = ctx.createRadialGradient(0, -50 * s + bob, 0, 0, -50 * s + bob, 16 * s);
    g.addColorStop(0, 'rgba(255,80,80,0.5)');
    g.addColorStop(1, 'rgba(255,80,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-16 * s, -66 * s + bob, 32 * s, 32 * s);
    ctx.globalAlpha = 1;
  }

  // ---- legs pedaling (visible from behind, alternating) ----
  const legSwing = Math.sin(pedal) * 10 * s;
  const legSwing2 = Math.sin(pedal + Math.PI) * 10 * s;
  const hipY = -64 * s + bob;
  const pedalY = -30 * s;
  // left leg
  drawLeg(ctx, -9 * s, hipY, -13 * s + legSwing * 0.4, pedalY + legSwing, style.pants, s);
  // right leg
  drawLeg(ctx, 9 * s, hipY, 13 * s + legSwing2 * 0.4, pedalY + legSwing2, style.pants, s);
  // pedals
  ctx.fillStyle = '#2c3e50';
  ctx.fillRect(-17 * s + legSwing * 0.4, pedalY + legSwing - 2 * s, 9 * s, 4 * s);
  ctx.fillRect(8 * s + legSwing2 * 0.4, pedalY + legSwing2 - 2 * s, 9 * s, 4 * s);

  // ---- upper body: rises and rocks out of the saddle when sprinting ----
  const stand = st.sprinting ? 1 : 0;
  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(stand * Math.sin(pedal) * 0.045);
  ctx.translate(0, -hipY - 5 * s * stand);

  // ---- torso ----
  const torsoW = 30 * s, torsoH = 40 * s;
  const torsoY = -104 * s + bob;
  const tg = ctx.createLinearGradient(0, torsoY, 0, torsoY + torsoH);
  tg.addColorStop(0, style.jersey);
  tg.addColorStop(1, shadeHex(style.jersey, -28));
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(-torsoW * 0.42, torsoY + torsoH);
  ctx.quadraticCurveTo(-torsoW * 0.55, torsoY + torsoH * 0.3, -torsoW * 0.30, torsoY);
  ctx.quadraticCurveTo(0, torsoY - 6 * s, torsoW * 0.30, torsoY);
  ctx.quadraticCurveTo(torsoW * 0.55, torsoY + torsoH * 0.3, torsoW * 0.42, torsoY + torsoH);
  ctx.closePath();
  ctx.fill();
  // jersey stripe (Slovak colors on legend bike)
  if (style.gold) {
    ctx.fillStyle = '#0b4ea2';
    ctx.fillRect(-torsoW * 0.36, torsoY + torsoH * 0.45, torsoW * 0.72, 4 * s);
    ctx.fillStyle = '#ee1c25';
    ctx.fillRect(-torsoW * 0.36, torsoY + torsoH * 0.45 + 4 * s, torsoW * 0.72, 4 * s);
  }
  // backpack hint on city bike
  if (st.bikeId === 'city') {
    ctx.fillStyle = '#8e44ad';
    ctx.beginPath();
    ctx.roundRect(-9 * s, torsoY + 7 * s, 18 * s, 16 * s, 4 * s);
    ctx.fill();
    ctx.fillStyle = '#6c3483';
    ctx.fillRect(-9 * s, torsoY + 13 * s, 18 * s, 3 * s);
  }

  // ---- arms to handlebars ----
  const barY = -70 * s + bob;
  const barSpread = 24 * s + Math.abs(lean) * 4 * s;
  ctx.strokeStyle = style.jersey;
  ctx.lineWidth = 7 * s;
  ctx.beginPath();
  ctx.moveTo(-torsoW * 0.34, torsoY + 10 * s);
  ctx.lineTo(-barSpread, barY);
  ctx.moveTo(torsoW * 0.34, torsoY + 10 * s);
  ctx.lineTo(barSpread, barY);
  ctx.stroke();
  // handlebar grips
  ctx.strokeStyle = '#1b2631';
  ctx.lineWidth = 5 * s;
  ctx.beginPath();
  ctx.moveTo(-barSpread - 4 * s, barY - 2 * s);
  ctx.lineTo(-barSpread + 4 * s, barY + 2 * s);
  ctx.moveTo(barSpread + 4 * s, barY - 2 * s);
  ctx.lineTo(barSpread - 4 * s, barY + 2 * s);
  ctx.stroke();
  // hands
  ctx.fillStyle = '#f0c8a0';
  ctx.beginPath(); ctx.arc(-barSpread, barY, 3.5 * s, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(barSpread, barY, 3.5 * s, 0, TAU); ctx.fill();

  // ---- head + helmet ----
  const headY = torsoY - 10 * s;
  const headX = lean * 6 * s;
  // neck
  ctx.fillStyle = '#f0c8a0';
  ctx.fillRect(headX - 3.5 * s, headY + 5 * s, 7 * s, 7 * s);
  // head
  ctx.beginPath();
  ctx.arc(headX, headY, 8.5 * s, 0, TAU);
  ctx.fillStyle = '#f0c8a0';
  ctx.fill();
  // helmet: dome covering the top of the head, no brim from behind
  ctx.beginPath();
  ctx.arc(headX, headY - 1.5 * s, 9.5 * s, Math.PI * 0.92, Math.PI * 2.08);
  ctx.fillStyle = style.helmet;
  ctx.fill();
  // helmet vents
  ctx.strokeStyle = shadeHex(style.helmet, -40);
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.moveTo(headX - 4 * s, headY - 8 * s); ctx.lineTo(headX - 2.5 * s, headY - 3 * s);
  ctx.moveTo(headX + 4 * s, headY - 8 * s); ctx.lineTo(headX + 2.5 * s, headY - 3 * s);
  ctx.stroke();
  ctx.restore();

  // boost flames
  if (st.boosting) {
    const flick = 0.7 + 0.3 * Math.sin(time * 40);
    const fg = ctx.createRadialGradient(0, -20 * s, 0, 0, -20 * s, 30 * s * flick);
    fg.addColorStop(0, 'rgba(255, 213, 79, 0.8)');
    fg.addColorStop(0.5, 'rgba(255, 120, 40, 0.4)');
    fg.addColorStop(1, 'rgba(255, 80, 0, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(-30 * s, -50 * s, 60 * s, 60 * s);
  }

  ctx.restore();
}

function drawLeg(ctx, hipX, hipY, kneeX, footY, color, s) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 9 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.quadraticCurveTo(hipX + (kneeX - hipX) * 0.3, (hipY + footY) / 2, kneeX, footY);
  ctx.stroke();
  // shoe
  ctx.fillStyle = '#ecf0f1';
  ctx.beginPath();
  ctx.ellipse(kneeX, footY + 2 * s, 5 * s, 3 * s, 0, 0, TAU);
  ctx.fill();
}

function shadeHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
