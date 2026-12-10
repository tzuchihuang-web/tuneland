// Note grid used by the Notes station (pitch and length).
// Rows = pitch (high at the top), columns = time. Fully keyboard operable (roving tab stop).
import { SCALE, noteName, pitchStyle, BEATS_PER_BAR } from './config.js';
import { totalBeats } from './song.js';

const ROW_H = 24;

export function renderGrid(root, song, opts) {
  const { res, colW, selected, onCell, focusKey } = opts;
  const rows = [...(opts.scale || SCALE)].reverse();
  const cols = Math.round(totalBeats(song) / res);
  root.innerHTML = '';
  const wrap = el('div', 'grid-wrap');
  const labels = el('div', 'grid-labels'); labels.setAttribute('aria-hidden', 'true');
  rows.forEach(m => {
    const st = pitchStyle(m), d = el('div');
    d.innerHTML = `<span class="swatch" style="background:${st.color};color:${st.color}"></span>${noteName(m)} <span aria-hidden="true">${st.symbol}</span>`;
    labels.append(d);
  });
  const scroll = el('div', 'grid-scroll');
  const bars = el('div', 'grid-bars'); bars.setAttribute('aria-hidden', 'true');
  const colsPerBar = BEATS_PER_BAR / res;
  for (let b = 0; b < song.bars; b++) { const s = el('span'); s.textContent = 'Bar ' + (b + 1); s.style.width = colsPerBar * colW + 'px'; bars.append(s); }
  const grid = el('div', 'note-grid');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', `Melody grid: ${rows.length} notes high to low, ${song.bars} bars. Use arrow keys to move, Enter to choose.`);
  grid.style.gridTemplateColumns = `repeat(${cols}, ${colW}px)`;
  grid.style.width = cols * colW + 'px';

  let focusR = 0, focusC = 0;
  if (focusKey) { focusR = Math.max(0, rows.indexOf(focusKey.midi)); focusC = Math.min(cols - 1, Math.round(focusKey.beat / res)); }
  else if (song.melody.length) { focusR = rows.indexOf(song.melody[0].midi); focusC = Math.round(song.melody[0].start / res); }

  const cells = [];
  rows.forEach((m, r) => {
    const rowEl = el('div'); rowEl.setAttribute('role', 'row'); rowEl.style.display = 'contents';
    for (let c = 0; c < cols; c++) {
      const beat = c * res;
      const btn = el('button', 'cell'); btn.type = 'button';
      if (beat % 1 === 0) btn.classList.add('beat-start');
      if (beat % BEATS_PER_BAR === 0) btn.classList.add('bar-start');
      btn.setAttribute('role', 'gridcell');
      btn.tabIndex = r === focusR && c === focusC ? 0 : -1;
      btn.setAttribute('aria-label', cellLabel(song, m, beat));
      btn.dataset.r = r; btn.dataset.c = c;
      btn.addEventListener('click', () => onCell({ midi: m, beat }));
      rowEl.append(btn); cells.push(btn);
    }
    grid.append(rowEl);
  });

  grid.addEventListener('keydown', e => {
    const t = e.target.closest('.cell'); if (!t) return;
    let r = +t.dataset.r, c = +t.dataset.c;
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Home: [0, -c], End: [0, cols - 1 - c] };
    if (!moves[e.key] || (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) return;
    e.preventDefault();
    r = Math.max(0, Math.min(rows.length - 1, r + moves[e.key][0])); c = Math.max(0, Math.min(cols - 1, c + moves[e.key][1]));
    t.tabIndex = -1; const n = cells[r * cols + c]; n.tabIndex = 0; n.focus();
  });

  // Note bars drawn over the cells (decorative for screen readers: the cell labels carry the same info).
  for (const n of song.melody) {
    const r = rows.indexOf(n.midi); if (r < 0) continue;
    const st = pitchStyle(n.midi), bar = el('div', 'note-bar');
    bar.setAttribute('aria-hidden', 'true');
    bar.style.background = st.color;
    bar.style.left = (n.start / res) * colW + 1 + 'px';
    bar.style.top = r * ROW_H + 2 + 'px';
    bar.style.width = (n.dur / res) * colW - 3 + 'px';
    bar.textContent = st.symbol;
    if (n === selected) bar.classList.add('selected');
    if (opts.onResize) addGrip(bar, n);
    grid.append(bar);
  }
  // Drag a note's right edge to make it longer or shorter, in half-beat steps.
  // It stops at the next note, so stretching never swallows another note.
  function addGrip(bar, n) {
    const grip = el('span', 'note-grip'); bar.append(grip);
    grip.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = (n.dur / res) * colW;
      const max = Math.min(...song.melody.filter(o => o.start > n.start).map(o => o.start), totalBeats(song)) - n.start;
      let dur = n.dur; bar.classList.add('resizing');
      const move = ev => {
        dur = Math.max(res, Math.min(max, Math.round((w0 + ev.clientX - x0) / colW) * res));
        bar.style.width = (dur / res) * colW - 3 + 'px';
      };
      const up = () => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        bar.classList.remove('resizing');
        opts.onResize(n, dur);
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    grip.addEventListener('click', e => e.stopPropagation());
  }
  scroll.append(bars, grid);
  wrap.append(labels, scroll);
  root.append(wrap);
  const legend = el('p', 'legend');
  legend.textContent = (opts.scale || SCALE).length > SCALE.length ? 'Each note has its own colour and symbol: C ■, D ●, E ▲, F ✱, G ✚, A ◆, B ▼. Higher rows are higher notes.' : 'Each note has its own colour and symbol: C ■, D ●, E ▲, G ✚, A ◆. Higher rows are higher notes.';
  root.append(legend);
  return { focusCell: (midi, beat) => { const r = rows.indexOf(midi), c = Math.round(beat / res); const b = cells[r * cols + c]; if (b) { cells.forEach(x => { x.tabIndex = -1; }); b.tabIndex = 0; b.focus(); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } } };
}

export function beatLabel(beat) {
  const bar = Math.floor(beat / BEATS_PER_BAR) + 1, inBar = beat - (bar - 1) * BEATS_PER_BAR;
  const whole = Math.floor(inBar) + 1, half = inBar % 1 ? ' and a half' : '';
  return `bar ${bar}, beat ${whole}${half}`;
}
export function lengthWords(d) { return d === 0.5 ? 'half a beat' : d === 1 ? '1 beat' : `${Math.floor(d)}${d % 1 ? '½' : ''} beats`; }

function cellLabel(song, midi, beat) {
  const here = song.melody.find(n => n.midi === midi && beat >= n.start && beat < n.start + n.dur);
  const base = `${noteName(midi)}, ${beatLabel(beat)}`;
  if (!here) return `${base}, empty`;
  if (here.start === beat) return `${base}, note starts here, lasts ${lengthWords(here.dur)}`;
  return `${base}, note continues`;
}

function el(tag, cls) { const e = document.createElement(tag); if (cls) e.className = cls; return e; }
