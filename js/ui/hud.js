// HUD controller — updates DOM overlay from game state. DOM-heavy by design.

import { formatInt, formatDistance, clamp } from '../core/utils.js';

const WEATHER_ICON = { clear: '☀️', wind: '💨', rain: '🌧️', fog: '🌫️' };
const WEATHER_LABEL = { clear: 'Clear', wind: 'Windy', rain: 'Rain', fog: 'Fog' };
const TIME_ICON = { day: '☀️', dawn: '🌅', dusk: '🌇', night: '🌙' };

export class Hud {
  constructor() {
    this.root = document.getElementById('hud');
    this.el = {
      speed: document.getElementById('hud-speed'),
      distance: document.getElementById('hud-distance'),
      score: document.getElementById('hud-score'),
      combo: document.getElementById('hud-combo'),
      comboX: document.getElementById('hud-combo-x'),
      comboFill: document.getElementById('hud-combo-fill'),
      condition: document.getElementById('hud-condition-fill'),
      stamina: document.getElementById('hud-stamina-fill'),
      boost: document.getElementById('hud-boost-fill'),
      weather: document.getElementById('hud-weather'),
      time: document.getElementById('hud-time'),
      magnets: document.getElementById('hud-magnets'),
      banner: document.getElementById('hud-district-banner'),
      bannerSk: document.getElementById('hud-district-name-sk'),
      bannerEn: document.getElementById('hud-district-name-en'),
      toast: document.getElementById('hud-toast'),
      bellHint: document.getElementById('hud-bell-hint'),
      photoPrompt: document.getElementById('hud-photo-prompt'),
      photoName: document.getElementById('hud-photo-name'),
      photoFilter: document.getElementById('hud-photo-filter'),
      chain: document.getElementById('hud-chain'),
      chainText: document.getElementById('hud-chain-text'),
      chainFill: document.getElementById('hud-chain-fill'),
      achToast: document.getElementById('hud-achievement-toast'),
      achIcon: document.getElementById('hud-achievement-icon'),
      achName: document.getElementById('hud-achievement-name'),
      ghost: document.getElementById('hud-ghost'),
      ghostText: document.getElementById('hud-ghost-text'),
      ta: document.getElementById('hud-ta'),
      taTime: document.getElementById('hud-ta-time'),
      taCp: document.getElementById('hud-ta-cp'),
    };
    this._toastTimer = null;
    this._bannerTimer = null;
    this._achTimer = null;
    this._lastCombo = 1;
    this._popupEls = new Map();
    this._popupBox = document.createElement('div');
    this._popupBox.style.cssText = 'position:absolute;top:40%;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:4px;pointer-events:none;';
    this.root.appendChild(this._popupBox);
    this._bellHintShown = false;
  }

  show(v) { this.root.classList.toggle('hidden', !v); }

  update(s, dt = 0.016) {
    const el = this.el;
    el.speed.textContent = s.speed;
    el.distance.textContent = s.distance >= 1000 ? (s.distance / 1000).toFixed(2) : Math.round(s.distance);
    el.distance.nextElementSibling.textContent = s.distance >= 1000 ? 'km' : 'm';
    el.score.textContent = formatInt(s.score);

    // combo
    if (s.combo > 1) {
      el.combo.classList.remove('hidden');
      el.comboX.textContent = 'x' + s.combo;
      el.comboFill.style.transform = `scaleX(${clamp(s.comboFill, 0, 1)})`;
      if (s.combo !== this._lastCombo) {
        el.comboX.classList.add('bump');
        setTimeout(() => el.comboX.classList.remove('bump'), 120);
        this._lastCombo = s.combo;
      }
    } else {
      el.combo.classList.add('hidden');
      this._lastCombo = 1;
    }

    // meters
    el.condition.style.width = clamp(s.condition, 0, 100) + '%';
    el.condition.classList.toggle('ok', s.condition > 35);
    el.stamina.style.width = clamp(s.stamina, 0, 100) + '%';
    el.stamina.parentElement.classList.toggle('exhausted', !!s.exhausted);
    el.boost.style.width = clamp(s.boost, 0, 100) + '%';

    // chips
    el.weather.textContent = `${WEATHER_ICON[s.weather] || ''} ${WEATHER_LABEL[s.weather] || s.weather}`;
    el.time.textContent = `${TIME_ICON[s.timeOfDay] || ''} ${s.timeOfDay}`;
    el.magnets.textContent = `🧲 ${s.magnets}`;

    // slivovica warning tint on boost meter
    el.boost.parentElement.style.outline = s.slivovica ? '2px solid rgba(255, 120, 60, 0.8)' : 'none';

    // trick chain
    if (s.chain > 1) {
      el.chain.classList.remove('hidden');
      const names = (s.chainNames || []).join(' → ');
      el.chainText.textContent = `CHAIN x${s.chain} · ${names} · +${Math.round((s.chainMultiplier - 1) * 100)}%`;
      el.chainFill.style.transform = `scaleX(${clamp(s.chainFill, 0, 1)})`;
    } else {
      el.chain.classList.add('hidden');
    }

    // photo prompt
    if (s.photoTarget && !s.photoMode) {
      el.photoPrompt.classList.remove('hidden');
      el.photoName.textContent = s.photoTarget;
      el.photoFilter.textContent = s.photoFilter && s.photoFilter !== 'Original' ? '· ' + s.photoFilter : '';
    } else {
      el.photoPrompt.classList.add('hidden');
    }

    // ghost gap (positive = ghost ahead of you)
    if (s.ghostGap !== null && s.ghostGap !== undefined) {
      el.ghost.classList.remove('hidden');
      const ahead = s.ghostGap >= 0;
      el.ghostText.textContent = `GHOST ${ahead ? '+' : ''}${Math.round(s.ghostGap)} m`;
      el.ghostText.className = ahead ? 'ahead' : 'behind';
    } else {
      el.ghost.classList.add('hidden');
    }

    // time attack clock + checkpoint splits
    if (s.taTime) {
      el.ta.classList.remove('hidden');
      el.taTime.textContent = '⏱ ' + s.taTime;
      const diff = s.taSplitDiff;
      const hasDiff = diff !== null && diff !== undefined && s.taCheckpoint > 0;
      el.taCp.textContent = `CP ${s.taCheckpoint}/6` + (hasDiff ? ` (${diff >= 0 ? '+' : ''}${diff.toFixed(1)})` : '');
      el.taCp.className = hasDiff ? (diff <= 0 ? 'ahead' : 'behind') : '';
    } else {
      el.ta.classList.add('hidden');
    }

    // popups (floating score text)
    this._syncPopups(s.popups, dt);

    // bell hint for the first seconds of the first ride
    if (!this._bellHintShown && s.distance > 30 && s.distance < 400) {
      el.bellHint.classList.remove('hidden');
    } else if (s.distance >= 400 && !this._bellHintShown) {
      el.bellHint.classList.add('hidden');
      this._bellHintShown = true;
    }
  }

  _syncPopups(popups, dt) {
    const seen = new Set();
    for (const p of popups) {
      seen.add(p);
      let el = this._popupEls.get(p);
      if (!el) {
        el = document.createElement('div');
        el.textContent = p.text;
        el.style.cssText = `font-weight:800;font-size:${p.kind === 'district' ? 22 : 16}px;color:${p.kind === 'nearmiss' ? '#4da3ff' : p.kind === 'magnet' ? '#ff8fa3' : '#ffd166'};text-shadow:0 2px 10px rgba(0,0,0,0.9);animation:toast-pop .2s cubic-bezier(.2,1.6,.4,1);transition:opacity .3s, transform .3s;`;
        this._popupBox.appendChild(el);
        this._popupEls.set(p, el);
      }
      el.style.opacity = clamp(p.t / 0.4, 0, 1);
      el.style.transform = `translateY(${-(1.2 - p.t) * 30}px)`;
    }
    for (const [p, el] of this._popupEls) {
      if (!seen.has(p)) {
        el.remove();
        this._popupEls.delete(p);
      }
    }
  }

  toast(text, duration = 1600) {
    const el = this.el.toast;
    el.textContent = text;
    el.classList.remove('hidden');
    // restart animation
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  districtBanner(district, announce = true) {
    const el = this.el.banner;
    this.el.bannerSk.textContent = district.nameSk;
    this.el.bannerEn.textContent = district.nameEn;
    el.classList.remove('hidden', 'fade-out');
    // restart animation
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(this._bannerTimer);
    if (announce) {
      this._bannerTimer = setTimeout(() => {
        el.classList.add('fade-out');
        setTimeout(() => el.classList.add('hidden'), 600);
      }, 2200);
    }
  }

  hideBanner() {
    this.el.banner.classList.add('hidden');
  }

  achievementToast(a) {
    const el = this.el.achToast;
    this.el.achIcon.textContent = a.icon;
    this.el.achName.textContent = a.name;
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(this._achTimer);
    this._achTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  reset() {
    this._bellHintShown = false;
    this.el.bellHint.classList.add('hidden');
    this.hideBanner();
    this.el.toast.classList.add('hidden');
    this.el.chain.classList.add('hidden');
    this.el.photoPrompt.classList.add('hidden');
    this.el.achToast.classList.add('hidden');
    this.el.ghost.classList.add('hidden');
    this.el.ta.classList.add('hidden');
    clearTimeout(this._achTimer);
    for (const [, el] of this._popupEls) el.remove();
    this._popupEls.clear();
  }
}
