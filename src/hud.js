// DOM HUD: item slot, rank/lap, speed, coins, wrong-way flash, countdown,
// canvas minimap, and the results table.
import { ITEM_EMOJI } from './items.js';

const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export class HUD {
  constructor(track) {
    this.el = {
      hud: document.getElementById('hud'),
      itemSlot: document.getElementById('itemSlot'),
      coinBox: document.getElementById('coinBox'),
      rank: document.querySelector('#rankBox .rank'),
      lap: document.querySelector('#rankBox .lap'),
      kmh: document.querySelector('#speedBox .kmh'),
      center: document.getElementById('centerMsg'),
      sub: document.getElementById('subMsg'),
      wrong: document.getElementById('wrongWay'),
      minimap: document.getElementById('minimap'),
      menu: document.getElementById('menu'),
      results: document.getElementById('results'),
      resultsTable: document.getElementById('resultsTable'),
    };
    this.mm = track.minimapPoints(170, 170);
    this.mmCtx = this.el.minimap.getContext('2d');
    this._lastItem = '';
  }

  showHud(v) { this.el.hud.classList.toggle('hidden', !v); }
  showMenu(v) { this.el.menu.classList.toggle('hidden', !v); }
  showResults(v) { this.el.results.classList.toggle('hidden', !v); }

  setCenter(text) { this.el.center.textContent = text || ''; }
  setSub(text) { this.el.sub.textContent = text || ''; }

  update(player, karts, rank, lapDisplay) {
    // item slot
    let itemHtml = '';
    if (player.item) {
      const e = ITEM_EMOJI[player.item.type] || '?';
      const charges = player.item.type === 'triple' ? (player.item.charges ?? 3) : 0;
      itemHtml = e + (charges > 1 ? `<span style="font-size:20px;position:absolute;bottom:2px;right:6px">×${charges}</span>` : '');
    } else if (player.itemRollT > 0) {
      itemHtml = '<span style="opacity:.5">🎲</span>';
    }
    if (itemHtml !== this._lastItem) {
      this.el.itemSlot.innerHTML = itemHtml;
      this._lastItem = itemHtml;
    }
    this.el.coinBox.textContent = `🪙 ${player.coins}`;
    this.el.rank.textContent = ORD[rank] || '?';
    this.el.lap.textContent = `LAP ${Math.min(lapDisplay, 3)}/3`;
    this.el.kmh.textContent = Math.round(Math.abs(player.speed) * 3.6);
    this.el.wrong.classList.toggle('hidden', !player.wrongWay);

    this._drawMinimap(karts, player);
  }

  _drawMinimap(karts, player) {
    const c = this.mmCtx;
    c.clearRect(0, 0, 170, 170);
    c.strokeStyle = 'rgba(255,255,255,.75)';
    c.lineWidth = 5;
    c.lineJoin = 'round';
    c.beginPath();
    this.mm.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
    c.closePath();
    c.stroke();
    for (const k of karts) {
      if (k === player) continue;
      const p = this.mm[k.idx];
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(p.x, p.y, 3.4, 0, Math.PI * 2); c.fill();
    }
    const pp = this.mm[player.idx];
    c.fillStyle = '#ffd23f';
    c.strokeStyle = '#000';
    c.beginPath(); c.arc(pp.x, pp.y, 5, 0, Math.PI * 2); c.fill(); c.stroke();
  }

  results(rows, playerCharId) {
    const fmt = (t) => t > 0 ? formatTime(t) : '—';
    let html = '<tr><th>#</th><th>Racer</th><th>Time</th><th>Best lap</th></tr>';
    rows.forEach((r, i) => {
      html += `<tr class="${r.isPlayer ? 'me' : ''}"><td>${i + 1}</td>` +
        `<td>${r.char.face} ${r.char.name}</td>` +
        `<td>${fmt(r.finishTime)}</td>` +
        `<td>${fmt(r.bestLap)}</td></tr>`;
    });
    this.el.resultsTable.innerHTML = html;
    this.showResults(true);
  }
}

export function formatTime(t) {
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(3).padStart(6, '0');
  return `${m}:${s}`;
}