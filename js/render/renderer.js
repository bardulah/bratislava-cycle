// Canvas renderer: pseudo-3D road, sprites, sky, water, weather, player.
// DOM access inside constructor/resize/render only.

import { clamp, lerp } from '../core/utils.js';
import {
  SEG_LEN, ROAD_WIDTH, CAMERA_HEIGHT, PLAYER_Z,
  DRAW_DISTANCE, RUMBLE_LEN, UNITS_PER_M, project,
} from './road.js';
import { drawPlayer } from './player-sprite.js';
import { drawLightningBolt, drawShootingStars, drawRainbow } from './sky.js';

export class Renderer {
  constructor(canvas, sprites) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.sprites = sprites;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.qualityScale = 1;
    this.shakeX = 0;
    this.shakeY = 0;
    this.skyOffset = 0;
    this.hillOffset = 0;
    this.zoom = 1;
    this._lastPlayerY = null;
    this.resize();
  }

  resize() {
    const cssW = this.canvas.clientWidth || window.innerWidth;
    const cssH = this.canvas.clientHeight || window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = cssW;
    this.height = cssH;
    this.canvas.width = Math.max(1, Math.round(cssW * this.dpr * this.qualityScale));
    this.canvas.height = Math.max(1, Math.round(cssH * this.dpr * this.qualityScale));
  }

  setQuality(q) {
    this.qualityScale = q === 'low' ? 0.66 : 1;
    this.resize();
  }

  /**
   * @param {object} g  Game instance (state.js) with world, player, weather,
   *                    sky, particles, settings, time, frameId, shake
   */
  render(g) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const player = g.player;
    const world = g.world;
    const weather = g.weather;
    const time = g.time;
    const frameId = g.frameId;

    // ---- screen shake ----
    let shakeMag = g.shake || 0;
    if (g.settings.shake === false) shakeMag = 0;
    if (shakeMag > 0.1) {
      this.shakeX = (Math.random() - 0.5) * shakeMag * this.dpr;
      this.shakeY = (Math.random() - 0.5) * shakeMag * this.dpr;
    } else { this.shakeX = 0; this.shakeY = 0; }

    ctx.save();
    ctx.translate(this.shakeX, this.shakeY);

    // ---- zoom punch: boost and speed push the camera in slightly ----
    const zoomTarget = 1
      + (player.boostingT > 0 ? 0.07 : 0)
      + clamp(player.speed01, 0, 1) * 0.03
      + (g.slowMoT > 0 ? 0.015 : 0);
    this.zoom += (zoomTarget - this.zoom) * 0.08;
    if (Math.abs(this.zoom - 1) > 0.001) {
      ctx.translate(w / 2, h * 0.62);
      ctx.scale(this.zoom, this.zoom);
      ctx.translate(-w / 2, -h * 0.62);
    }

    const position = player.cameraZ;
    const playerZAbs = position + PLAYER_Z;
    const baseIdx = world._segIndexAt(position);
    const baseSegment = world.segments[baseIdx];
    const trackLen = world.trackLength;
    const basePercent = ((((position % trackLen) + trackLen) % trackLen) % SEG_LEN) / SEG_LEN;
    const playerSegment = world.segments[world._segIndexAt(playerZAbs)];
    const playerPercent = ((((playerZAbs % trackLen) + trackLen) % trackLen) % SEG_LEN) / SEG_LEN;
    const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);

    // parallax accumulators
    this.skyOffset += baseSegment.curve * player.speed * 0.00002 * this.dpr;
    if (this._lastPlayerY === null) this._lastPlayerY = playerY;
    this.hillOffset = clamp(this.hillOffset + (playerY - this._lastPlayerY) * 0.06 * this.dpr, -h * 0.25, h * 0.25);
    this._lastPlayerY = playerY;

    const horizonY = h / 2 + this.hillOffset;
    const fog = weather.fogAmount;
    const night = 1 - weather.daylight;
    this._rain = weather.rainAmount;
    const drawDist = Math.max(40, Math.floor(DRAW_DISTANCE * (1 - fog * 0.5) * (g.settings.quality === 'low' ? 0.7 : 1)));

    // ---- sky ----
    const pal = g.sky.draw(ctx, w, h, horizonY, weather.dayTime, this.skyOffset, this.hillOffset, time, weather);
    // stateless sky extras: meteors at night, rainbow when rain clears
    drawShootingStars(ctx, { w, horizonY, time, night });
    if (g.rainbowT > 0) {
      drawRainbow(ctx, { w, h, horizonY, alpha: Math.min(1, g.rainbowT / 2) * (1 - weather.rainAmount) });
    }

    // ---- project + draw segments, near → far ----
    const cameraX = player.playerX * ROAD_WIDTH;
    const cameraY = playerY + CAMERA_HEIGHT;
    let maxy = h;
    let x = 0;
    let dx = -(baseSegment.curve * basePercent);

    const segs = [];
    let farSeg = null;
    for (let n = 0; n < drawDist; n++) {
      const idx = (baseIdx + n) % world.segments.length;
      const seg = world.segments[idx];
      const looped = idx < baseIdx;
      const zAdj = position - (looped ? trackLen : 0);
      seg.clip = maxy;
      seg._culled = false;
      seg._frame = frameId;
      project(seg.p1, cameraX - x, cameraY, zAdj, w, h);
      project(seg.p2, cameraX - x - dx, cameraY, zAdj, w, h);
      x += dx;
      dx += seg.curve;
      segs.push(seg);

      if (seg.p1.camera.z < 80 || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) {
        seg._culled = true;
        continue;
      }
      this._drawSegment(ctx, seg, w, h, n / drawDist, fog, g, time);
      maxy = seg.p2.screen.y;
      farSeg = seg;
    }

    // ---- far ground: blend the gap between the farthest segment and the
    // horizon so there is no hard line where the world ends. Water sides get
    // water-colored extensions that follow the road edge. ----
    if (farSeg && maxy > horizonY && maxy < h) {
      const d0 = farSeg.districtRef;
      // match the rain-grayed sky so there is no seam at the horizon
      const horCol = rainTint(pal.hor, weather.rainAmount);
      const gg = ctx.createLinearGradient(0, horizonY, 0, maxy);
      gg.addColorStop(0, horCol);
      gg.addColorStop(1, shadeMix(farSeg.palette.ground, pal.hor, 0.55));
      ctx.fillStyle = gg;
      ctx.fillRect(0, horizonY, w, maxy - horizonY + 1);

      const bothNow = d0 && d0.waterBothAfterM && farSeg.localM >= d0.waterBothAfterM;
      const wL = d0 && (d0.waterLeft || bothNow);
      const wR = d0 && (d0.waterRight || bothNow);
      if (wL || wR) {
        const nightNow = night > 0.5;
        const wg = ctx.createLinearGradient(0, horizonY, 0, maxy);
        wg.addColorStop(0, horCol);
        wg.addColorStop(1, nightNow ? '#0e2a3f' : '#2e86c1');
        ctx.fillStyle = wg;
        const eL = farSeg.p2.screen.x - farSeg.p2.screen.w;
        const eR = farSeg.p2.screen.x + farSeg.p2.screen.w;
        // edges converge toward the road center at the horizon (vanishing point)
        const vx = farSeg.p2.screen.x;
        if (wL) {
          ctx.beginPath();
          ctx.moveTo(eL, maxy); ctx.lineTo(0, maxy);
          ctx.lineTo(0, horizonY); ctx.lineTo(vx, horizonY);
          ctx.closePath(); ctx.fill();
        }
        if (wR) {
          ctx.beginPath();
          ctx.moveTo(eR, maxy); ctx.lineTo(w, maxy);
          ctx.lineTo(w, horizonY); ctx.lineTo(vx, horizonY);
          ctx.closePath(); ctx.fill();
        }
      }
    }

    // ---- static sprites & pickups, far → near ----
    for (let n = segs.length - 1; n >= 0; n--) {
      const seg = segs[n];
      const z = seg.p1.camera.z;
      if (z < 150) continue;
      // roadside decorations are culled/faded when very close (avoids giant
      // lamp posts and trees filling the screen); gameplay props stay solid
      if (z >= 500) {
        const fade = clamp((z - 500) / 2000, 0, 1);
        for (const sp of seg.sprites) {
          const def = this.sprites.get(sp.name);
          if (def) this._drawSprite(ctx, def, seg, sp.offset, w, night, seg.clip, fade);
        }
      }
      for (const p of seg.props) {
        if (p.type === 'pickup') {
          this._drawPickup(ctx, p, seg, w, time, night, world.lap);
        } else if (!p.decal && p.sprite) {
          const def = this.sprites.get(p.sprite);
          if (def) this._drawSprite(ctx, def, seg, p.offset, w, night, seg.clip);
        }
      }
    }

    // ---- dynamic objects, far → near ----
    const dynamics = world.dynamics
      .filter((o) => o.z - position > 100 && o.z - position < drawDist * SEG_LEN)
      .sort((a, b) => b.z - a.z);
    for (const o of dynamics) {
      const seg = world.segments[world._segIndexAt(o.z)];
      if (seg._frame !== frameId || seg._culled) continue;
      const pct = ((((o.z % trackLen) + trackLen) % trackLen) % SEG_LEN) / SEG_LEN;
      const scale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
      const sx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + scale * o.offset * w / 2;
      const sy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const def = this.sprites.get(o.sprite);
      if (!def) continue;
      const destW = def.worldW * scale * w / 2;
      const destH = def.worldH * scale * w / 2;
      if (destW < 1 || destH < 1 || destW > w * 3) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, seg.clip);
      ctx.clip();
      ctx.drawImage(def.canvas, sx - destW / 2, sy - destH, destW, destH);
      ctx.restore();
      if (night > 0.25 && def.nightGlow) {
        this._drawGlow(ctx, sx, sy - destH * def.nightGlow.y, destW * (def.nightGlow.r || 0.35), def.nightGlow.color, night * 0.8);
      }
      if (o.hazard === 'vehicle' && Math.random() < 0.05 && g.particles) {
        g.particles.emitExhaust(sx + (Math.random() - 0.5) * destW * 0.5, sy - destH * 0.15);
      }
    }

    // ---- ghost racer: translucent hologram of your best run ----
    if (g.ghostState && g.ghostPlayer && g.state === 'riding') {
      const gz = g.ghostState.z * UNITS_PER_M;
      const relZ = gz - position;
      if (relZ > 150 && relZ < drawDist * SEG_LEN) {
        const gseg = world.segments[world._segIndexAt(gz)];
        if (gseg._frame === frameId && !gseg._culled) {
          const gpct = ((((gz % trackLen) + trackLen) % trackLen) % SEG_LEN) / SEG_LEN;
          const gproj = lerp(gseg.p1.screen.scale, gseg.p2.screen.scale, gpct);
          const gsx = lerp(gseg.p1.screen.x, gseg.p2.screen.x, gpct) + gproj * (g.ghostState.x * ROAD_WIDTH) * w / 2;
          const gsy = lerp(gseg.p1.screen.y, gseg.p2.screen.y, gpct);
          // sub-linear distance falloff (pow 0.75) keeps the ghost readable
          // far ahead while matching the player's size at player depth
          const gs = 2.5 * (h / 800) * clamp(Math.pow(PLAYER_Z / relZ, 0.75), 0.12, 2.6);
          this._drawGhostRider(ctx, gsx, gsy, gs, time);
        }
      }
    }

    // ---- player ----
    if (g.state !== 'menu' || g.showPlayerInMenu) {
      const pScale = (h / 800) * 1.7;
      const px = w / 2 + player.playerX * w * 0.05 + player.lean * w * 0.02;
      const py = h * 0.93;
      if (night > 0.3) {
        const lg = ctx.createRadialGradient(px, h * 0.72, 0, px, h * 0.72, w * 0.22);
        lg.addColorStop(0, `rgba(255, 244, 200, ${0.20 * night})`);
        lg.addColorStop(1, 'rgba(255, 244, 200, 0)');
        ctx.fillStyle = lg;
        ctx.fillRect(px - w * 0.22, h * 0.5, w * 0.44, h * 0.5);
      }
      drawPlayer(ctx, px, py, pScale * this.dpr, {
        lean: player.lean,
        pedalPhase: player.pedalPhase,
        wheelie: player.wheelie,
        hopY: -player.hopY * (h / 800) * 0.5,
        crash: player.crashT > 0 ? 1 - player.crashT / 0.55 : 0,
        crashDir: player.crashDir,
        boosting: player.boostingT > 0,
        sprinting: player.sprinting,
        exhausted: player.exhausted,
        bikeId: player.bike.id,
        night,
        speed01: player.speed01,
      }, time);
    }

    // ---- night darkness with visibility hole around the player ----
    if (night > 0.05) {
      const cx = w / 2;
      const cy = h * 0.68;
      const dg = ctx.createRadialGradient(cx, cy, h * 0.12, cx, cy, h * 0.85);
      dg.addColorStop(0, 'rgba(4, 8, 18, 0)');
      dg.addColorStop(0.55, `rgba(4, 8, 18, ${0.28 * night})`);
      dg.addColorStop(1, `rgba(4, 8, 18, ${0.62 * night})`);
      ctx.fillStyle = dg;
      ctx.fillRect(0, 0, w, h);
    }

    // ---- particles ----
    if (g.particles) g.particles.draw(ctx);

    // ---- fog / rain overlays ----
    if (fog > 0.02) {
      ctx.fillStyle = `rgba(205, 212, 220, ${fog * 0.5})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (weather.rainAmount > 0.05) {
      ctx.fillStyle = `rgba(120, 140, 160, ${weather.rainAmount * 0.12})`;
      ctx.fillRect(0, 0, w, h);
      // wet sheen on the road area
      if (weather.rainAmount > 0.25) {
        const sg = ctx.createLinearGradient(0, h * 0.55, 0, h);
        sg.addColorStop(0, 'rgba(170, 190, 210, 0)');
        sg.addColorStop(1, `rgba(170, 190, 210, ${weather.rainAmount * 0.10})`);
        ctx.fillStyle = sg;
        ctx.fillRect(0, h * 0.55, w, h * 0.45);
      }
    }

    // ---- boost vignette ----
    if (player.boostingT > 0 && g.settings.speedlines !== false) {
      const bg = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.75);
      bg.addColorStop(0, 'rgba(255,255,255,0)');
      bg.addColorStop(1, 'rgba(180, 200, 255, 0.25)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }

    // ---- damage flash ----
    if (player.invulnT > 0.75) {
      const flashA = clamp((player.invulnT - 0.75) * 1.6, 0, 0.5) * (g.settings.reduceFlashing ? 0.4 : 1);
      ctx.fillStyle = `rgba(255, 60, 60, ${flashA})`;
      ctx.fillRect(0, 0, w, h);
    }

    // ---- critical condition: pulsing red vignette ----
    if (g.state === 'riding' && player.condition > 0 && player.condition < 25) {
      const urgency = 1 - player.condition / 25;
      // photosensitivity mode: static vignette instead of a pulsing one
      const pulse = g.settings.reduceFlashing ? 0.5 : 0.5 + 0.5 * Math.sin(time * (6 + urgency * 6));
      const vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, h * 0.85);
      vg.addColorStop(0, 'rgba(255, 40, 40, 0)');
      vg.addColorStop(1, `rgba(255, 30, 30, ${(0.18 + 0.22 * pulse) * urgency})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    // ---- lightning flash ----
    if (g.lightningFlash > 0.01) {
      if (g.lightningFlash > 0.12 && g.lightningSeed) {
        drawLightningBolt(ctx, {
          w, h, horizonY,
          seed: g.lightningSeed,
          intensity: Math.min(1, g.lightningFlash * 1.6) * (g.settings.reduceFlashing ? 0.5 : 1),
        });
      }
      const flashA = g.lightningFlash * g.lightningFlash * 0.85 * (g.settings.reduceFlashing ? 0.3 : 1);
      ctx.fillStyle = `rgba(235, 240, 255, ${flashA})`;
      ctx.fillRect(0, 0, w, h);
    }

    // ---- photo mode: viewfinder + flash ----
    if (g.photoMode) {
      const m = h * 0.06;
      const bw = w * 0.08;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 3 * this.dpr;
      // corner brackets
      const corners = [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]];
      for (const [cx, cy, sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * bw, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * bw);
        ctx.stroke();
      }
      // caption
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.font = `${Math.round(20 * this.dpr)}px "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(g.photoMode.name, w / 2, h - m - 14 * this.dpr);
      ctx.font = `${Math.round(12 * this.dpr)}px "Segoe UI", sans-serif`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.fillText('BAJK · Bratislava', w / 2, m + 22 * this.dpr);
    }
    if (g.photoFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${g.photoFlash * 0.9 * (g.settings.reduceFlashing ? 0.35 : 1)})`;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------- segments

  _drawSegment(ctx, seg, w, h, fogPercent, fog, g, time) {
    const p1 = seg.p1.screen;
    const p2 = seg.p2.screen;
    const pal = seg.palette;
    const rumble = Math.floor(seg.index / RUMBLE_LEN) % 2 === 0;

    const fogFactor = fog > 0 ? Math.exp(-fogPercent * fogPercent * 4 * fog) : 0;
    // permanent aerial perspective so distance reads even in clear weather
    const daylight = g.weather.daylight;
    const haze = Math.pow(fogPercent, 2.2) * 0.42 * (0.3 + 0.7 * daylight);
    const dim = Math.max(clamp(fogFactor, 0, 0.85), haze);
    const col = (c) => (dim > 0.02 ? shadeMix(c, '#cdd4dc', dim * 0.8) : c);

    // ground band (full width)
    ctx.fillStyle = col(rumble ? pal.ground : pal.groundDark);
    ctx.fillRect(0, p2.y, w, p1.y - p2.y + 1);

    // water beside the road (Danube!)
    const d = seg.districtRef;
    if (d) {
      const bothNow = d.waterBothAfterM && seg.localM >= d.waterBothAfterM;
      const waterLeft = d.waterLeft || bothNow;
      const waterRight = d.waterRight || bothNow;
      const night = 1 - g.weather.daylight;
      if (waterLeft) this._waterPolygon(ctx, p2.x - p2.w, p2.y, p1.x - p1.w, p1.y, true, w, seg.index, time, night, col);
      if (waterRight) this._waterPolygon(ctx, p2.x + p2.w, p2.y, p1.x + p1.w, p1.y, false, w, seg.index, time, night, col);
    }

    // rumble strips
    const r1 = p1.w / 5;
    const r2 = p2.w / 5;
    ctx.fillStyle = col(rumble ? pal.rumble : pal.rumbleDark);
    poly4(ctx, p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y);
    poly4(ctx, p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y);

    // road surface
    ctx.fillStyle = col(rumble ? pal.road : pal.roadDark);
    poly4(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y);

    // cobblestone rows: horizontal joints + staggered vertical ticks.
    // Faded near the camera where the 1-segment approximation looks worst.
    if (pal.cobble && g.settings.quality !== 'low') {
      const prox = clamp(0.20 - p1.scale * 40, 0.04, 0.20);
      ctx.strokeStyle = col(`rgba(0,0,0,${prox.toFixed(3)})`);
      ctx.lineWidth = Math.max(1, p2.w * 0.008);
      ctx.beginPath();
      ctx.moveTo(p2.x - p2.w, p2.y);
      ctx.lineTo(p2.x + p2.w, p2.y);
      ctx.stroke();
      // staggered vertical joints on alternating segments, upper band only
      if (seg.index % 2 === 0) {
        const rows = 5;
        const parity = (seg.index / 2) % 2;
        ctx.strokeStyle = col(`rgba(0,0,0,${(prox * 0.6).toFixed(3)})`);
        ctx.lineWidth = Math.max(1, p2.w * 0.005);
        ctx.beginPath();
        for (let i = 0; i < rows; i++) {
          const f = (i + 0.5 + parity * 0.5) / rows;
          if (f > 1) continue;
          const xt = p2.x - p2.w + f * p2.w * 2;
          const xb = p1.x - p1.w + f * p1.w * 2;
          const ym = p2.y + (p1.y - p2.y) * 0.45;
          const xm = xt + (xb - xt) * 0.45;
          ctx.moveTo(xt, p2.y);
          ctx.lineTo(xm, ym);
        }
        ctx.stroke();
      }
    }

    // lane markers (dashed; not on cobble)
    if (!pal.cobble && rumble) {
      const lw1 = p1.w * 2 / 3;
      const lw2 = p2.w * 2 / 3;
      ctx.fillStyle = col(pal.lane);
      const laneW1 = Math.max(1, p1.w * 0.02);
      const laneW2 = Math.max(1, p2.w * 0.02);
      for (const side of [-1, 1]) {
        const x1 = p1.x + side * (p1.w - lw1 / 2) - (side < 0 ? laneW1 : 0);
        const x2 = p2.x + side * (p2.w - lw2 / 2) - (side < 0 ? laneW2 : 0);
        poly4(ctx, x1, p1.y, x1 + laneW1, p1.y, x2 + laneW2, p2.y, x2, p2.y);
      }
    }

    // decals on the road surface
    for (const p of seg.props) {
      if (p.decal) this._drawDecal(ctx, p, seg, w, col);
    }
  }

  _waterPolygon(ctx, innerTopX, y2, innerBotX, y1, isLeft, w, segIndex, time, night, col) {
    const outerX = isLeft ? 0 : w;
    const phase = Math.sin(time * 1.6 + segIndex * 0.35);
    const base = night > 0.5 ? '#0e2a3f' : '#2e86c1';
    const alt = night > 0.5 ? '#0a1f30' : '#2573a8';
    ctx.fillStyle = col(phase > 0 ? base : alt);
    ctx.beginPath();
    ctx.moveTo(innerTopX, y2);
    ctx.lineTo(outerX, y2);
    ctx.lineTo(outerX, y1);
    ctx.lineTo(innerBotX, y1);
    ctx.closePath();
    ctx.fill();
    if (segIndex % 3 === 0) {
      ctx.strokeStyle = `rgba(255,255,255,${0.10 + 0.08 * phase})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lerp(innerTopX, outerX, 0.3), y2);
      ctx.lineTo(lerp(innerBotX, outerX, 0.3), y1);
      ctx.stroke();
    }
  }

  _drawDecal(ctx, p, seg, w, col) {
    const p1 = seg.p1.screen;
    const p2 = seg.p2.screen;
    // fade decals out very close to the camera (avoids giant craters underfoot)
    const near = clamp((seg.p1.camera.z - 250) / 450, 0, 1);
    if (near <= 0.02) return;
    const scale = (p1.scale + p2.scale) / 2;
    const cx = (p1.x + p2.x) / 2 + scale * p.offset * w / 2;
    const cy = (p1.y + p2.y) / 2;
    const rx = Math.max(1, (p.w / 2) * scale * w / 2);
    const ry = Math.max(1, rx * 0.28);
    ctx.save();
    if (near < 1) ctx.globalAlpha = near;

    if (p.type === 'pothole') {
      ctx.fillStyle = col('#4a443c');
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col('#2e2a26');
      ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.78, ry * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    } else if (p.type === 'manhole') {
      ctx.fillStyle = col('#5d6d7e');
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col('#2c3e50');
      ctx.lineWidth = Math.max(1, rx * 0.08);
      ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.75, ry * 0.75, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (p.type === 'rails') {
      const halfW1 = p1.w;
      const halfW2 = p2.w;
      ctx.fillStyle = col('#3a3f44');
      poly4(ctx, p1.x - halfW1, p1.y, p1.x + halfW1, p1.y, p2.x + halfW2, p2.y, p2.x - halfW2, p2.y);
      ctx.strokeStyle = col('#b8c4cc');
      ctx.lineWidth = Math.max(1.5, p1.w * 0.03);
      ctx.beginPath();
      ctx.moveTo(p1.x - halfW1, p1.y); ctx.lineTo(p1.x + halfW1, p1.y);
      ctx.moveTo(p2.x - halfW2, p2.y); ctx.lineTo(p2.x + halfW2, p2.y);
      ctx.stroke();
      ctx.strokeStyle = col('#57534b');
      ctx.lineWidth = Math.max(1, p1.w * 0.015);
      for (let i = -2; i <= 2; i++) {
        const tx1 = p1.x + (i / 2.5) * halfW1;
        const tx2 = p2.x + (i / 2.5) * halfW2;
        ctx.beginPath(); ctx.moveTo(tx1, p1.y); ctx.lineTo(tx2, p2.y); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- sprites

  _drawSprite(ctx, def, seg, offset, w, night, clipY, alpha = 1) {
    const scale = seg.p1.screen.scale;
    const sx = seg.p1.screen.x + scale * offset * w / 2;
    const sy = seg.p1.screen.y;
    const destW = def.worldW * scale * w / 2;
    const destH = def.worldH * scale * w / 2;
    if (destW < 1.5 || destH < 1.5 || destW > w * 4) return;
    // safety: never let a sprite tower over the whole screen (near-camera pop)
    if (destH > ctx.canvas.height * 1.6) return;
    if (sx + destW / 2 < 0 || sx - destW / 2 > w) return;
    const dy = sy - destH;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, clipY);
    ctx.clip();
    if (alpha < 1) ctx.globalAlpha = alpha;
    ctx.drawImage(def.canvas, sx - destW / 2, dy, destW, destH);
    ctx.restore();
    if (night > 0.25 && def.nightGlow) {
      this._drawGlow(ctx, sx, dy + destH * def.nightGlow.y, destW * (def.nightGlow.r || 0.4), def.nightGlow.color, night * 0.7);
    }
    // wet road reflection: vertical light streak below glowing sprites
    if (this._rain > 0.25 && def.nightGlow) {
      this._drawWetReflection(ctx, sx, sy, destW, def.nightGlow.color, this._rain);
    }
  }

  /** Fake wet-asphalt reflection: a soft vertical streak under a light. */
  _drawWetReflection(ctx, x, groundY, width, color, rain) {
    const h = Math.min(width * 1.6, 220 * this.dpr);
    const w = Math.max(3, width * 0.22);
    const g = ctx.createLinearGradient(0, groundY, 0, groundY + h);
    g.addColorStop(0, `rgba(${color}, ${0.30 * rain})`);
    g.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, groundY, w, h);
  }

  _drawPickup(ctx, p, seg, w, time, night, currentLap) {
    if (p.collectedLap === currentLap) return;
    const def = this.sprites.get(p.kind);
    if (!def) return;
    const scale = seg.p1.screen.scale;
    const bob = Math.sin(time * 3 + p.bobPhase) * 40; // world units
    const sx = seg.p1.screen.x + scale * p.offset * w / 2;
    const sy = seg.p1.screen.y - scale * (120 + bob) * w / 2;
    const destW = def.worldW * scale * w / 2;
    const destH = def.worldH * scale * w / 2;
    if (destW < 1.5 || destW > w) return;
    // glow
    const glowColor = p.kind === 'halusky' ? '255, 220, 150' : p.kind === 'magnet' ? '255, 100, 120' : '255, 170, 80';
    this._drawGlow(ctx, sx, sy - destH / 2, destW * 0.9, glowColor, 0.5 + night * 0.4);
    ctx.drawImage(def.canvas, sx - destW / 2, sy - destH, destW, destH);
  }

  _drawGlow(ctx, x, y, r, color, alpha) {
    if (r < 2) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color}, ${0.55 * alpha})`);
    g.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /** Hologram-style ghost rider: translucent blue silhouette, visually
   *  distinct from the player (research: ghosts must not be confusable). */
  _drawGhostRider(ctx, x, y, s, time) {
    const pedal = Math.sin(time * 9);
    ctx.save();
    ctx.translate(x, y);
    // ground glow
    const gg = ctx.createRadialGradient(0, 0, 0, 0, 0, 30 * s);
    gg.addColorStop(0, 'rgba(120, 190, 255, 0.20)');
    gg.addColorStop(1, 'rgba(120, 190, 255, 0)');
    ctx.fillStyle = gg;
    ctx.fillRect(-30 * s, -12 * s, 60 * s, 24 * s);
    ctx.strokeStyle = 'rgba(150, 210, 255, 0.7)';
    ctx.fillStyle = 'rgba(150, 210, 255, 0.35)';
    ctx.lineWidth = Math.max(1, 2 * s);
    // wheels
    for (const wx of [-13 * s, 13 * s]) {
      ctx.beginPath();
      ctx.arc(wx, -10 * s, 10 * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    // frame
    ctx.beginPath();
    ctx.moveTo(-13 * s, -10 * s);
    ctx.lineTo(0, -24 * s);
    ctx.lineTo(13 * s, -10 * s);
    ctx.moveTo(0, -24 * s);
    ctx.lineTo(-2 * s, -36 * s);
    ctx.stroke();
    // pedaling legs blur
    ctx.globalAlpha = 0.35 + 0.25 * pedal;
    ctx.beginPath();
    ctx.moveTo(-2 * s, -36 * s);
    ctx.lineTo(-6 * s + pedal * 4 * s, -22 * s);
    ctx.lineTo(-13 * s, -10 * s);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // body + head, leaning forward
    ctx.beginPath();
    ctx.ellipse(0, -42 * s, 7 * s, 11 * s, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(3 * s, -56 * s, 6 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ------------------------------------------------------- helpers

function poly4(ctx, x1, y1, x2, y2, x3, y3, x4, y4) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function shadeMix(hex, target, t) {
  if (!hex.startsWith('#')) return hex;
  const n = parseInt(hex.slice(1), 16);
  const m = parseInt(target.slice(1), 16);
  const r = Math.round(lerp((n >> 16) & 255, (m >> 16) & 255, t));
  const g = Math.round(lerp((n >> 8) & 255, (m >> 8) & 255, t));
  const b = Math.round(lerp(n & 255, m & 255, t));
  return `rgb(${r},${g},${b})`;
}

/** Blend an 'rgb(r,g,b)' color toward the rain gray, matching sky.draw's overlay. */
function rainTint(cssRGB, rainAmt) {
  if (rainAmt <= 0.02) return cssRGB;
  const m = cssRGB.match(/\d+/g);
  if (!m || m.length < 3) return cssRGB;
  const t = rainAmt * 0.55;
  const r = Math.round(+m[0] * (1 - t) + 84 * t);
  const g = Math.round(+m[1] * (1 - t) + 96 * t);
  const b = Math.round(+m[2] * (1 - t) + 108 * t);
  return `rgb(${r},${g},${b})`;
}
