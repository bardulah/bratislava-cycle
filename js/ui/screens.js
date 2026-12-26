// Screen manager: menus, garage, settings, pause, results. Wires DOM buttons
// to game callbacks. DOM-heavy by design.

import { formatInt, formatDistance, dateKey } from '../core/utils.js';
import { BIKES, getBike } from '../game/bikes.js';
import { ACHIEVEMENTS, getAchievement } from '../game/achievements.js';
import { Upgrades, UPGRADE_STATS, MAX_TIER, upgradeCost, upgradeEffect } from '../game/upgrades.js';
import { formatTime } from '../game/timeattack.js';
import { makeBikeThumb } from '../render/sprites.js';

const SCREENS = ['loading', 'menu', 'garage', 'howto', 'settings', 'pause', 'results', 'achievements', 'gallery'];

export class Screens {
  /**
   * @param {object} deps { store, audio, callbacks }
   * callbacks: { onStartRun(daily), onResume(), onQuit(), onMenu(), onSettingsChanged() }
   */
  constructor(deps) {
    this.store = deps.store;
    this.audio = deps.audio;
    this.cb = deps.callbacks;
    this.current = 'loading';
    this._settingsReturn = 'menu';
    this._thumbCache = new Map();
    this.upgrades = new Upgrades(this.store.data.upgrades);
    this._bind();
  }

  show(name) {
    for (const s of SCREENS) {
      document.getElementById('screen-' + s).classList.toggle('hidden', s !== name);
    }
    this.current = name;
    if (name === 'menu') this.refreshMenu();
    if (name === 'garage') this.refreshGarage();
    if (name === 'settings') this.refreshSettings();
    if (name === 'achievements') this.refreshAchievements();
    if (name === 'gallery') this.refreshGallery();
  }

  hideAll() {
    for (const s of SCREENS) {
      document.getElementById('screen-' + s).classList.add('hidden');
    }
    this.current = null;
  }

  // ---------------------------------------------------------------- binding

  _bind() {
    const click = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', () => { this.audio.init(); this.audio.uiClick(); fn(); });
    };

    click('btn-ride', () => this.cb.onStartRun(false, 'endless'));
    click('btn-daily', () => this.cb.onStartRun(true, 'endless'));
    click('btn-timeattack', () => this.cb.onStartRun(false, 'timeattack'));
    click('btn-garage', () => this.show('garage'));
    click('btn-howto', () => this.show('howto'));
    click('btn-achievements', () => this.show('achievements'));
    click('btn-gallery', () => this.show('gallery'));
    click('btn-achievements-back', () => this.show('menu'));
    click('btn-gallery-back', () => this.show('menu'));
    click('btn-settings', () => { this._settingsReturn = 'menu'; this.show('settings'); });
    click('btn-garage-back', () => this.show('menu'));
    click('btn-howto-back', () => this.show('menu'));
    click('btn-settings-back', () => this.show(this._settingsReturn));
    click('btn-resume', () => this.cb.onResume());
    click('btn-pause-settings', () => { this._settingsReturn = 'pause'; this.show('settings'); });
    click('btn-quit', () => this.cb.onQuit());
    click('btn-ride-again', () => this.cb.onStartRun(this._lastDaily || false, this._lastMode || 'endless'));
    click('btn-results-menu', () => this.cb.onMenu());
    click('btn-reset-data', () => {
      if (window.confirm('Reset all progress? Bikes, magnets, records — everything.')) {
        this.store.reset();
        this.cb.onSettingsChanged();
        this.refreshMenu();
        this.audio.uiConfirm();
      }
    });

    // settings inputs
    const s = this.store.settings;
    const bindRange = (id, key) => {
      const el = document.getElementById(id);
      el.value = s[key];
      el.addEventListener('input', () => {
        this.store.setSetting(key, +el.value);
        this.cb.onSettingsChanged();
      });
    };
    bindRange('set-master', 'master');
    bindRange('set-music', 'music');
    bindRange('set-sfx', 'sfx');

    const bindCheck = (id, key) => {
      const el = document.getElementById(id);
      el.checked = !!s[key];
      el.addEventListener('change', () => {
        this.store.setSetting(key, el.checked);
        this.cb.onSettingsChanged();
      });
    };
    bindCheck('set-shake', 'shake');
    bindCheck('set-speedlines', 'speedlines');
    bindCheck('set-reduceflash', 'reduceFlashing');

    const q = document.getElementById('set-quality');
    q.value = s.quality;
    q.addEventListener('change', () => {
      this.store.setSetting('quality', q.value);
      this.cb.onSettingsChanged();
    });

    // Enter on menu = ride
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.current === 'menu') {
        this.audio.init();
        this.cb.onStartRun(false, 'endless');
      }
    });
  }

  // ---------------------------------------------------------------- menu

  refreshMenu() {
    const d = this.store.data;
    document.getElementById('menu-best').textContent = d.stats.bestScore > 0
      ? `Best: ${formatInt(d.stats.bestScore)}`
      : 'Best: —';
    document.getElementById('menu-lifetime').textContent =
      `${formatDistance(d.stats.totalDistance)} ridden · ${d.stats.rides} rides`;
    document.getElementById('garage-magnets').textContent = `🧲 ${d.magnets}`;

    // achievements + gallery counts
    const aCount = document.getElementById('achievements-count');
    if (aCount) aCount.textContent = `${d.achievements.length}/${ACHIEVEMENTS.length}`;
    const gCount = document.getElementById('gallery-count');
    if (gCount) gCount.textContent = d.photos.length > 0 ? `${d.photos.length}` : '';

    // time attack best
    const taBest = document.getElementById('menu-ta-best');
    if (taBest) taBest.textContent = d.timeAttack ? formatTime(d.timeAttack.timeSec) : '';

    // daily streak
    const streak = this._dailyStreak();
    const todayBest = this.store.dailyBest(dateKey());
    document.getElementById('daily-streak').textContent =
      streak > 0 ? `🔥 ${streak} day${streak > 1 ? 's' : ''}` : (todayBest > 0 ? `best ${formatInt(todayBest)}` : '');
  }

  _dailyStreak() {
    const daily = this.store.data.daily;
    let streak = 0;
    const d = new Date();
    // today counts only if played; otherwise start from yesterday
    if (!daily[dateKey(d)]) d.setDate(d.getDate() - 1);
    while (daily[dateKey(d)] > 0) {
      streak++;
      d.setDate(d.getDate() - 1);
      if (streak > 365) break;
    }
    return streak;
  }

  // ---------------------------------------------------------------- achievements

  refreshAchievements() {
    const grid = document.getElementById('achievements-grid');
    grid.innerHTML = '';
    let unlocked = 0;
    for (const a of ACHIEVEMENTS) {
      const has = this.store.hasAchievement(a.id);
      if (has) unlocked++;
      const item = document.createElement('div');
      item.className = 'achievement-item ' + (has ? 'unlocked' : 'locked');
      item.innerHTML = `
        <span class="a-icon">${a.icon}</span>
        <div><div class="a-name">${a.name}</div><div class="a-desc">${a.desc}</div></div>`;
      grid.appendChild(item);
    }
    document.getElementById('achievements-progress').textContent =
      `${unlocked} / ${ACHIEVEMENTS.length} unlocked`;
  }

  // ---------------------------------------------------------------- gallery

  refreshGallery() {
    const grid = document.getElementById('gallery-grid');
    grid.innerHTML = '';
    const photos = this.store.photos;
    if (photos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gallery-empty';
      empty.textContent = 'No photos yet. Ride near a landmark and press C to capture it.';
      grid.appendChild(empty);
      return;
    }
    for (const p of photos) {
      const item = document.createElement('div');
      item.className = 'gallery-item';
      const img = document.createElement('img');
      img.src = p.url;
      img.alt = p.name;
      const cap = document.createElement('div');
      cap.className = 'g-caption';
      const date = new Date(p.date);
      cap.innerHTML = `<strong>${p.name}</strong><span>${p.filter ? p.filter + ' · ' : ''}${date.toLocaleDateString()}</span>`;
      item.appendChild(img);
      item.appendChild(cap);
      grid.appendChild(item);
    }
  }

  // ---------------------------------------------------------------- garage

  refreshGarage() {
    const list = document.getElementById('garage-list');
    list.innerHTML = '';
    const d = this.store.data;

    for (const bike of BIKES) {
      const owned = this.store.isUnlocked(bike.id);
      const selected = d.selectedBike === bike.id;
      const kmUnlock = bike.unlockKm && d.stats.totalDistance >= bike.unlockKm * 1000;

      const item = document.createElement('div');
      item.className = 'garage-item' + (selected ? ' selected' : '') + (owned ? '' : ' locked');

      // thumbnail
      let thumb = this._thumbCache.get(bike.id);
      if (!thumb) {
        thumb = makeBikeThumb(bike.id);
        this._thumbCache.set(bike.id, thumb);
      }
      const thumbClone = document.createElement('canvas');
      thumbClone.width = thumb.width;
      thumbClone.height = thumb.height;
      thumbClone.getContext('2d').drawImage(thumb, 0, 0);
      item.appendChild(thumbClone);

      // info
      const info = document.createElement('div');
      info.className = 'garage-info';
      const stats = bike.blurb || [];
      let pills = '';
      for (let i = 0; i < stats.length; i += 2) {
        pills += `<span class="stat-pill">${stats[i]} ${stats[i + 1]}</span>`;
      }
      info.innerHTML = `
        <div class="garage-name">${bike.nameEn}<span class="sk">${bike.name}</span></div>
        <div class="garage-desc">${bike.desc}</div>
        <div class="garage-stats">${pills}</div>`;
      item.appendChild(info);

      // action
      const action = document.createElement('div');
      action.className = 'garage-action';
      if (selected) {
        action.innerHTML = '<span class="garage-equipped">Equipped</span>';
      } else if (owned || kmUnlock) {
        action.innerHTML = '<span class="garage-owned">Owned</span>';
      } else {
        const afford = d.magnets >= bike.price;
        action.innerHTML = `<span class="garage-price" style="opacity:${afford ? 1 : 0.5}">🧲 ${bike.price}</span>`;
        if (bike.unlockKm) {
          action.innerHTML += `<div style="font-size:10px;color:var(--text-dim);margin-top:4px">or ride ${bike.unlockKm} km</div>`;
        }
      }
      item.appendChild(action);

      item.addEventListener('click', () => this._garageClick(bike, owned || kmUnlock));
      list.appendChild(item);
    }
    this.refreshUpgrades();
  }

  /** Upgrade panel for the currently selected bike. */
  refreshUpgrades() {
    const box = document.getElementById('garage-upgrades');
    if (!box) return;
    box.innerHTML = '';
    const bikeId = this.store.data.selectedBike;
    const bike = getBike(bikeId);
    const tiers = this.upgrades.getTiers(bikeId);
    const title = document.createElement('div');
    title.className = 'upgrades-title';
    title.textContent = `Upgrades — ${bike.nameEn}`;
    box.appendChild(title);

    const LABELS = { speed: 'Top speed', handling: 'Handling', stamina: 'Stamina' };
    for (const stat of UPGRADE_STATS) {
      const tier = tiers[stat];
      const cost = upgradeCost(tier);
      const row = document.createElement('div');
      row.className = 'upgrade-row';
      const pips = '●'.repeat(tier) + '○'.repeat(MAX_TIER - tier);
      const effect = Math.round((upgradeEffect(stat, tier) - 1) * 100);
      row.innerHTML = `<span class="u-name">${LABELS[stat]}</span>`
        + `<span class="u-pips">${pips}</span>`
        + `<span class="u-effect">+${effect}%</span>`;
      const btn = document.createElement('button');
      btn.className = 'btn btn-small';
      if (cost === null) {
        btn.textContent = 'MAX';
        btn.disabled = true;
      } else {
        btn.textContent = `🧲 ${cost}`;
        btn.disabled = this.store.magnets < cost;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const r = this.upgrades.buy(bikeId, stat, this.store.magnets);
          if (r.ok) {
            this.store.spendMagnets(r.spent);
            this.store.data.upgrades = this.upgrades.serialize();
            this.store.save();
            this.audio.unlock();
            this.refreshGarage();
            this.refreshMenu();
          } else {
            this.audio.uiClick();
          }
        });
      }
      row.appendChild(btn);
      box.appendChild(row);
    }
  }

  _garageClick(bike, owned) {
    this.audio.init();
    if (owned) {
      this.store.selectBike(bike.id);
      this.audio.uiConfirm();
      this.refreshGarage();
      return;
    }
    if (this.store.spendMagnets(bike.price)) {
      this.store.unlockBike(bike.id);
      this.store.selectBike(bike.id);
      this.audio.unlock();
      this.refreshGarage();
      this.refreshMenu();
    } else {
      this.audio.uiClick();
      // deny shake
      const list = document.getElementById('garage-list');
      list.style.animation = 'none';
      void list.offsetWidth;
      list.style.animation = 'toast-pop 0.3s';
    }
  }

  // ---------------------------------------------------------------- settings

  refreshSettings() {
    const s = this.store.settings;
    document.getElementById('set-master').value = s.master;
    document.getElementById('set-music').value = s.music;
    document.getElementById('set-sfx').value = s.sfx;
    document.getElementById('set-quality').value = s.quality;
    document.getElementById('set-shake').checked = !!s.shake;
    document.getElementById('set-speedlines').checked = !!s.speedlines;
    document.getElementById('set-reduceflash').checked = !!s.reduceFlashing;
  }

  // ---------------------------------------------------------------- pause

  showPause(hudState) {
    if (hudState) {
      document.getElementById('pause-stats').textContent =
        `${formatDistance(hudState.distance)} · ${formatInt(hudState.score)} pts · ${hudState.district.nameEn}`;
    }
    this.show('pause');
  }

  // ---------------------------------------------------------------- results

  showResults({ run, record }) {
    this._lastDaily = run.daily;
    this._lastMode = run.mode || 'endless';
    document.getElementById('results-title').innerHTML =
      run.reason === 'crash' ? 'Ride Over <span class="panel-sk">Koniec jazdy</span>'
      : 'Ride Ended <span class="panel-sk">Koniec jazdy</span>';
    document.getElementById('results-newbest').classList.toggle('hidden', !record.isBest);

    document.getElementById('res-distance').textContent = formatDistance(run.distance);
    document.getElementById('res-topspeed').textContent = Math.round(run.topSpeed) + ' km/h';
    document.getElementById('res-district').textContent = run.district;
    document.getElementById('res-combo').textContent = 'x' + run.bestCombo;
    document.getElementById('res-nearmiss').textContent = run.nearMisses;
    document.getElementById('res-halusky').textContent = run.halusky;
    document.getElementById('res-score').textContent = formatInt(run.score);
    document.getElementById('res-magnets').textContent = run.magnets;
    document.getElementById('res-magnetbonus').textContent = '+' + record.magnetBonus;

    // unlocks
    const unlocks = document.getElementById('res-unlocks');
    unlocks.innerHTML = '';
    for (const id of record.unlocks) {
      const bike = getBike(id);
      const div = document.createElement('div');
      div.className = 'unlock-note';
      div.textContent = `Unlocked: ${bike.nameEn} (${bike.name}) — visit the garage!`;
      unlocks.appendChild(div);
    }
    if (record.dailyBest) {
      const div = document.createElement('div');
      div.className = 'unlock-note';
      div.textContent = 'New daily challenge best!';
      unlocks.appendChild(div);
    }
    for (const id of record.achievements || []) {
      const a = getAchievement(id);
      if (!a) continue;
      const div = document.createElement('div');
      div.className = 'unlock-note';
      div.textContent = `Achievement: ${a.icon} ${a.name} — ${a.desc}`;
      unlocks.appendChild(div);
    }

    // time attack result block
    const taBox = document.getElementById('results-ta');
    if (taBox) {
      if (run.mode === 'timeattack' && run.taTime !== null && run.taTime !== undefined) {
        const medalIcon = { gold: '🥇', silver: '🥈', bronze: '🥉' }[run.taMedal] || '';
        const medalName = run.taMedal ? run.taMedal.toUpperCase() + ' medal' : 'no medal — bronze is 5:20';
        taBox.classList.remove('hidden');
        taBox.innerHTML = `<div class="ta-title">⏱ ${formatTime(run.taTime)} ${medalIcon}</div>`
          + `<div>${medalName}</div>`
          + (run.taBest ? '<div class="ta-best">New best time!</div>' : '');
      } else {
        taBox.classList.add('hidden');
        taBox.innerHTML = '';
      }
    }

    // leaderboard
    const lb = document.getElementById('results-leaderboard');
    lb.innerHTML = '<h3>Local leaderboard</h3>';
    const rows = this.store.leaderboard;
    rows.forEach((e, i) => {
      const div = document.createElement('div');
      const isMe = e.score === Math.round(run.score) && e.date === run.date && e.distance === Math.round(run.distance);
      div.className = 'lb-row' + (isMe ? ' me' : '');
      div.innerHTML = `<span><span class="lb-rank">${i + 1}.</span>${formatInt(e.score)} pts · ${formatDistance(e.distance)}${e.daily ? ' · daily' : ''}</span><span>${e.district}</span>`;
      lb.appendChild(div);
    });
    if (rows.length === 0) {
      lb.innerHTML += '<div class="lb-row">No rides yet — be the first!</div>';
    }

    this.show('results');
  }

  // ---------------------------------------------------------------- loading

  setLoading(pct, text) {
    document.getElementById('loading-fill').style.width = pct + '%';
    if (text) document.getElementById('loading-text').textContent = text;
  }
}
