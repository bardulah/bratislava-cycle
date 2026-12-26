// Screen-space particle system: dust, rain, splashes, sparkles, speed lines,
// leaves, exhaust, confetti. DOM-free (ctx passed to draw).

import { TAU } from '../core/utils.js';

export class Particles {
  constructor(max = 400) {
    this.max = max;
    this.list = [];
  }

  clear() { this.list.length = 0; }

  spawn(p) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({
      x: p.x, y: p.y,
      vx: p.vx || 0, vy: p.vy || 0,
      life: p.life || 1, maxLife: p.life || 1,
      size: p.size || 3,
      color: p.color || '#ffffff',
      gravity: p.gravity || 0,
      drag: p.drag ?? 1,
      type: p.type || 'dot',
      rot: p.rot || 0,
      vr: p.vr || 0,
      grow: p.grow || 0,
    });
  }

  /** Rain streaks across the whole screen. intensity 0..1 */
  emitRain(w, h, intensity, wind, dt) {
    const count = Math.floor(intensity * 140 * dt * 60 / 60 * 4);
    for (let i = 0; i < count; i++) {
      this.spawn({
        x: Math.random() * (w + 100) - 50,
        y: -10,
        vx: wind * 120 + 40,
        vy: 500 + Math.random() * 300,
        life: 1.2, size: 1 + Math.random() * 1.5,
        color: 'rgba(174, 214, 241, 0.5)',
        type: 'rain',
      });
    }
  }

  emitSplash(x, y) {
    for (let i = 0; i < 3; i++) {
      this.spawn({
        x: x + (Math.random() - 0.5) * 10, y,
        vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 60,
        life: 0.3, size: 1.5, color: 'rgba(174, 214, 241, 0.7)',
        gravity: 400, type: 'dot',
      });
    }
  }

  /** Expanding ring on wet ground where a raindrop hits. */
  emitRipple(x, y) {
    this.spawn({
      x, y,
      life: 0.5, size: 2, grow: 90,
      color: 'rgba(174, 214, 241, 0.5)',
      type: 'ripple',
    });
  }

  emitDust(x, y, surface) {
    const color = surface === 'cobble' ? 'rgba(189, 183, 107, 0.5)' : 'rgba(189, 195, 199, 0.4)';
    this.spawn({
      x: x + (Math.random() - 0.5) * 14, y,
      vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 30,
      life: 0.5, size: 2 + Math.random() * 3, color,
      gravity: -10, grow: 8, type: 'dot',
    });
  }

  emitSparkle(x, y, color = '#ffd166') {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * TAU;
      const sp = 60 + Math.random() * 140;
      this.spawn({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        life: 0.5 + Math.random() * 0.3, size: 2 + Math.random() * 2,
        color, gravity: 120, drag: 0.96, type: 'spark',
      });
    }
  }

  emitSpeedline(w, h, cx) {
    const side = Math.random() < 0.5 ? -1 : 1;
    this.spawn({
      x: cx + side * (w * 0.3 + Math.random() * w * 0.2),
      y: h * (0.25 + Math.random() * 0.5),
      vx: side * -(300 + Math.random() * 300), vy: 0,
      life: 0.25, size: 1 + Math.random() * 2,
      color: 'rgba(255,255,255,0.5)', type: 'line',
    });
  }

  emitLeaf(w, h, wind) {
    this.spawn({
      x: Math.random() * w, y: -10,
      vx: wind * 80 + 20 + Math.random() * 30, vy: 40 + Math.random() * 50,
      life: 4, size: 3 + Math.random() * 3,
      color: Math.random() < 0.5 ? '#e67e22' : '#f1c40f',
      type: 'leaf', rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 6,
      drag: 0.999,
    });
  }

  emitExhaust(x, y) {
    this.spawn({
      x, y,
      vx: (Math.random() - 0.5) * 20, vy: -15 - Math.random() * 20,
      life: 0.8, size: 4 + Math.random() * 4,
      color: 'rgba(149, 165, 166, 0.35)', grow: 14, type: 'dot',
    });
  }

  emitConfetti(w, h) {
    const colors = ['#ffffff', '#0b4ea2', '#ee1c25', '#ffd166'];
    for (let i = 0; i < 40; i++) {
      this.spawn({
        x: Math.random() * w, y: -20,
        vx: (Math.random() - 0.5) * 100, vy: 80 + Math.random() * 120,
        life: 2.5 + Math.random(), size: 3 + Math.random() * 3,
        color: colors[i % colors.length],
        gravity: 60, type: 'confetti',
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 10,
      });
    }
  }

  /** Skid mark: dark streak that scrolls toward the viewer with the road. */
  emitSkid(x, y, scrollPxPerSec) {
    this.spawn({
      x: x + (Math.random() - 0.5) * 8, y,
      vx: (Math.random() - 0.5) * 20, vy: scrollPxPerSec,
      life: 0.45, size: 5 + Math.random() * 4,
      color: 'rgba(20, 18, 16, 0.55)', type: 'skid', drag: 1,
    });
  }

  /** Landing burst: ring of dust when touching down from a hop. */
  emitLandingBurst(x, y, surface) {
    const color = surface === 'cobble' ? 'rgba(189, 183, 107, 0.6)' : 'rgba(189, 195, 199, 0.5)';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      this.spawn({
        x, y,
        vx: Math.cos(a) * (60 + Math.random() * 80),
        vy: Math.sin(a) * 30 - 20,
        life: 0.4 + Math.random() * 0.2, size: 2 + Math.random() * 3,
        color, gravity: 120, drag: 0.94, grow: 6, type: 'dot',
      });
    }
  }

  /** Orange sparks — rail hits, grinds, metal contact. */
  emitSparks(x, y, n = 8) {
    for (let i = 0; i < n; i++) {
      this.spawn({
        x, y,
        vx: (Math.random() - 0.5) * 260, vy: -60 - Math.random() * 160,
        life: 0.25 + Math.random() * 0.25, size: 1.5 + Math.random() * 1.5,
        color: Math.random() < 0.5 ? '#ffd166' : '#ff9d5d',
        gravity: 500, drag: 0.98, type: 'spark',
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 20,
      });
    }
  }

  update(dt) {
    const l = this.list;
    for (let i = l.length - 1; i >= 0; i--) {
      const p = l[i];
      p.life -= dt;
      if (p.life <= 0) { l.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.size += p.grow * dt;
    }
  }

  draw(ctx) {
    for (const p of this.list) {
      const a = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      switch (p.type) {
        case 'rain':
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
          ctx.stroke();
          break;
        case 'line':
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.05, p.y);
          ctx.stroke();
          break;
        case 'spark': {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
          break;
        }
        case 'leaf': {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
          break;
        }
        case 'confetti': {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          ctx.restore();
          break;
        }
        case 'skid': {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.35, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
          break;
        }
        case 'ripple':
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, Math.max(0.5, p.size), Math.max(0.5, p.size) * 0.3, 0, 0, TAU);
          ctx.stroke();
          break;
        default:
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.5, p.size), 0, TAU);
          ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
