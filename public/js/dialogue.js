// The guide talks: a step-by-step conversation that waits for the player to try things.
// A step: { say, shape?, next?: 'label', wait?: (type, data) => reply|true|false, actions?: [{label, run, primary}], highlight?: selector }

export class Conversation {
  constructor({ text, actions, onShape, onStep }) {
    this.textEl = text; this.actionsEl = actions; this.onShape = onShape || (() => {}); this.onStep = onStep || (() => {});
    this.steps = []; this.i = -1; this.lit = null;
  }

  start(steps) { this.steps = steps; this.i = -1; this.advance(); }

  advance() {
    this.i++;
    const s = this.steps[this.i];
    if (!s) return;
    this.show(s);
  }

  show(s, override) {
    this.clearLight();
    this.textEl.textContent = override || (typeof s.say === 'function' ? s.say() : s.say);
    this.onShape(s.shape || 'cube');
    this.actionsEl.innerHTML = '';
    const add = (label, run, primary) => {
      const b = document.createElement('button'); b.type = 'button';
      b.className = 'btn small-btn ' + (primary ? 'primary' : 'ghost'); b.textContent = label;
      b.addEventListener('click', run); this.actionsEl.append(b); return b;
    };
    for (const a of s.actions || []) add(a.label, a.run, a.primary);
    if (s.next) add(s.next, () => this.advance(), true);
    if (s.wait && !s.noSkip) add('Skip this tip', () => this.advance(), false);
    if (s.highlight) { this.lit = document.querySelector(s.highlight); this.lit?.classList.add('spotlight'); }
    this.onStep(s);
  }

  // Player actions arrive here. A waiting step reacts, then the conversation moves on.
  emit(type, data) {
    const s = this.steps[this.i];
    if (!s || !s.wait) return;
    const r = s.wait(type, data);
    if (!r) return;
    this.clearLight();
    if (typeof r === 'string') {
      // Say the reaction, then continue when the player is ready.
      const reaction = { say: r, shape: s.replyShape || 'happy', next: 'Next' };
      this.steps.splice(this.i + 1, 0, reaction);
    }
    this.advance();
  }

  focusFirst() { this.actionsEl.querySelector('button')?.focus(); }
  clearLight() { this.lit?.classList.remove('spotlight'); this.lit = null; }
}
