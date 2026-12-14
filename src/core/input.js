import { clamp } from './utils.js';

export class Input {
  constructor() {
    this.keys = new Set();
    this.vector = { x: 0, y: 0 };
    this.joy = { x: 0, y: 0 };
    this.enabled = true;
    this.typing = false;
    this.onInteract = null;
    this.onMenu = null;
    this.onChat = null;
    this.onEscape = null;
    this.onTap = null;
    this.onAnyKey = null;
    this._joyPointer = null;
    this._bound = false;
    this._canvas = null;
    this._joyEl = null;
    this._knobEl = null;
    this._lastKeyAt = 0;
  }

  attach(canvas, joyEl, knobEl) {
    this._canvas = canvas;
    this._joyEl = joyEl;
    this._knobEl = knobEl;
    if (this._bound) return;
    this._bound = true;

    this._onKeyDown = (e) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') { e.preventDefault(); this.onEscape?.(); return; }
      const tag = document.activeElement?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;
      if (typing) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar'].includes(e.key)) e.preventDefault();
      this.keys.add(k);
      this.onAnyKey?.();
      if (k === 'e' || k === ' ' || k === 'spacebar') {
        if (this.enabled) this.onInteract?.();
        return;
      }
      if (k === 'enter') { this.onChat?.(); return; }
      if (k === 'm') { this.onMenu?.(); return; }
      this._recalc();
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.key.toLowerCase());
      this._recalc();
    };
    this._onBlur = () => { this.keys.clear(); this._recalc(); };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);

    if (this._joyEl) {
      const area = this._joyEl;
      area.addEventListener('pointerdown', (e) => {
        if (this._joyPointer !== null) return;
        this._joyPointer = e.pointerId;
        area.setPointerCapture?.(e.pointerId);
        this._updateJoy(e);
        e.preventDefault();
      });
      area.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this._joyPointer) return;
        this._updateJoy(e);
        e.preventDefault();
      });
      const end = (e) => {
        if (e.pointerId !== this._joyPointer) return;
        this._joyPointer = null;
        this.joy.x = 0;
        this.joy.y = 0;
        if (this._knobEl) this._knobEl.style.transform = 'translate(0px, 0px)';
        this._recalc();
      };
      area.addEventListener('pointerup', end);
      area.addEventListener('pointercancel', end);
      area.addEventListener('lostpointercapture', end);
    }

    if (this._canvas) {
      let down = null;
      this._canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
      this._canvas.addEventListener('pointerup', (e) => {
        if (!down || down.id !== e.pointerId) return;
        const d = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        const dt = performance.now() - down.t;
        down = null;
        if (d > 18 || dt > 900) return;
        if (!this.enabled) return;
        const rect = this._canvas.getBoundingClientRect();
        this.onTap?.((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
      });
    }
  }

  _updateJoy(e) {
    if (!this._joyEl) return;
    const r = this._joyEl.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const max = r.width * 0.34;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    if (this._knobEl) this._knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    this.joy.x = clamp(dx / max, -1, 1);
    this.joy.y = clamp(dy / max, -1, 1);
    this._recalc();
  }

  _recalc() {
    let x = 0, y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    x += this.joy.x;
    y += this.joy.y;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.vector.x = Math.abs(x) < 0.08 ? 0 : x;
    this.vector.y = Math.abs(y) < 0.08 ? 0 : y;
  }

  setEnabled(v) {
    this.enabled = v;
    if (!v) {
      this.keys.clear();
      this.joy.x = 0;
      this.joy.y = 0;
      this._recalc();
    }
  }

  isTyping() {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this._bound = false;
  }
}
