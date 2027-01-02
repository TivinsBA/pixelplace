export class WorldMap {
  constructor(canvas, { width = 720, height = 360 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    if (!this.ctx) throw new Error("Браузер не смог создать холст карты.");
    this.width = width; this.height = height;
    this.pixels = new Map(); this.owners = new Map(); this.pending = new Map(); this.userId = null;
    this.zoom = 1.5;
    this.maxZoom = 100; this.showGrid = true; this.offsetX = 0; this.offsetY = 0;
    this.color = "#18212B"; this.mode = "draw"; this.brush = 1; this.pendingLimit = Infinity;
    this.drag = null; this.pointers = new Map(); this.pinch = null;
    this.onChange = () => {}; this.onPointer = () => {}; this.onZoom = () => {};
    this.onPixel = () => {}; this.onPick = () => {}; this.onInspect = () => {};
    this.authorNames = new Map(); this.holdTimer = null;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.bind(); this.resize();
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(r.width * d));
    this.canvas.height = Math.max(1, Math.round(r.height * d));
    this.dpr = d; this.draw();
  }
  baseScale() { return 1; }
  view() {
    const s = this.baseScale() * this.zoom;
    return { s, x: (this.canvas.clientWidth - this.width * s) / 2 + this.offsetX, y: (this.canvas.clientHeight - this.height * s) / 2 + this.offsetY };
  }
  geoPoint(lon, lat) { return [(lon + 180) / 360 * this.width, (90 - lat) / 180 * this.height]; }
  draw() {
    const c = this.ctx, w = this.canvas.clientWidth, h = this.canvas.clientHeight, d = this.dpr || 1;
    if (!w || !h) return;
    c.setTransform(d, 0, 0, d, 0, 0);
    const ocean = c.createLinearGradient(0, 0, w, h);
    ocean.addColorStop(0, "#0b2b3a"); ocean.addColorStop(1, "#102f3c");
    c.fillStyle = ocean; c.fillRect(0, 0, w, h);
    const v = this.view();
    c.save(); c.translate(v.x, v.y); c.scale(v.s, v.s);
    c.fillStyle = "#123849"; c.fillRect(0, 0, this.width, this.height);
    if (this.showGrid && this.zoom >= 1) {
      c.strokeStyle = "rgba(190,220,220,.16)"; c.lineWidth = .55 / this.zoom;
      const left = Math.max(0, Math.floor(-v.x / v.s));
      const right = Math.min(this.width, Math.ceil((w - v.x) / v.s));
      const top = Math.max(0, Math.floor(-v.y / v.s));
      const bottom = Math.min(this.height, Math.ceil((h - v.y) / v.s));
      for (let x = left; x <= right; x++) { c.beginPath(); c.moveTo(x, top); c.lineTo(x, bottom); c.stroke(); }
      for (let y = top; y <= bottom; y++) { c.beginPath(); c.moveTo(left, y); c.lineTo(right, y); c.stroke(); }
    }
    const minX = Math.max(0, Math.floor(-v.x / v.s) - 1);
    const maxX = Math.min(this.width - 1, Math.ceil((w - v.x) / v.s) + 1);
    const minY = Math.max(0, Math.floor(-v.y / v.s) - 1);
    const maxY = Math.min(this.height - 1, Math.ceil((h - v.y) / v.s) + 1);
    for (const [key, color] of this.pixels) {
      const comma = key.indexOf(","), x = Number(key.slice(0, comma)), y = Number(key.slice(comma + 1));
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      c.fillStyle = color; c.fillRect(x, y, 1, 1);
    }
    // Pending pixels are a local preview only; they are not saved or broadcast.
    for (const [key, pixel] of this.pending) {
      const comma = key.indexOf(","), x = Number(key.slice(0, comma)), y = Number(key.slice(comma + 1));
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      if (pixel.erase) {
        c.fillStyle = "rgba(255,255,255,.62)";
        c.fillRect(x, y, 1, 1);
        c.strokeStyle = "rgba(255,255,255,.9)";
        c.lineWidth = .12 / this.zoom;
        c.strokeRect(x, y, 1, 1);
      } else {
        c.fillStyle = pixel.color;
        c.globalAlpha = .78;
        c.fillRect(x, y, 1, 1);
        c.globalAlpha = 1;
        c.strokeStyle = "rgba(255,255,255,.8)";
        c.lineWidth = .12 / this.zoom;
        c.strokeRect(x, y, 1, 1);
      }
    }
    c.restore();
  }
  point(e) {
    const r = this.canvas.getBoundingClientRect(), v = this.view();
    return { x: Math.floor((e.clientX - r.left - v.x) / v.s), y: Math.floor((e.clientY - r.top - v.y) / v.s) };
  }
  setGridVisible(visible) { this.showGrid = Boolean(visible); this.draw(); }
  setColor(color) { this.color = color; }
  setMode(mode) { this.mode = mode; }
  setBrush(size) { this.brush = Math.max(1, Math.min(8, Number(size) || 1)); }
  setPendingLimit(limit) {
    this.pendingLimit = Math.max(0, Math.floor(Number(limit) || 0));
    let drawCount = [...this.pending.values()].filter(pixel => !pixel.erase).length;
    let removed = 0;
    if (drawCount > this.pendingLimit) {
      for (const [key, pixel] of [...this.pending.entries()].reverse()) {
        if (drawCount <= this.pendingLimit) break;
        if (!pixel.erase) { this.pending.delete(key); drawCount--; removed++; }
      }
      this.draw();
    }
    return removed;
  }
  paint(p) {
    if (p.x < 0 || p.y < 0 || p.x >= this.width || p.y >= this.height) return;
    for (let yy = 0; yy < this.brush; yy++) for (let xx = 0; xx < this.brush; xx++) {
      const x = p.x + xx, y = p.y + yy;
      if (x >= this.width || y >= this.height) continue;
      const key = x + "," + y;
      if (this.mode === "erase") {
        const owner = this.owners.get(key);
        if (!owner || !this.userId || owner !== this.userId) continue;
        this.pending.set(key, { x, y, erase: true });
      } else if (this.mode === "draw") {
        if (!this.pending.has(key) && [...this.pending.values()].filter(pixel => !pixel.erase).length >= this.pendingLimit) continue;
        this.pending.set(key, { x, y, color: this.color });
      }
    }
    this.draw(); this.onChange();
  }
  commitPending() {
    const items = [...this.pending.values()];
    this.pending.clear();
    for (const pixel of items) {
      if (pixel.erase) {
        this.pixels.delete(pixel.x + "," + pixel.y);
        this.owners.delete(pixel.x + "," + pixel.y);
      } else {
        this.pixels.set(pixel.x + "," + pixel.y, pixel.color);
        this.owners.set(pixel.x + "," + pixel.y, this.userId);
      }
      this.onPixel(pixel);
    }
    this.draw(); this.onChange();
    return items.length;
  }
  undoPendingPixel() {
    const last = [...this.pending.keys()].pop();
    if (!last) return false;
    this.pending.delete(last);
    this.draw(); this.onChange();
    return true;
  }
  cancelPending() {
    const count = this.pending.size;
    this.pending.clear();
    this.draw(); this.onChange();
    return count;
  }
  render() { this.draw(); this.onChange(); }
  setUserId(id) { this.userId = id; }
  setRemotePixel(x, y, color, userId = null, username = null) {
    const key = x + "," + y; this.pixels.set(key, color);
    if (userId) this.owners.set(key, userId); else this.owners.delete(key);
    if (username) this.authorNames.set(key, username); else if (!userId) this.authorNames.delete(key);
  }
  deleteRemotePixel(x, y) { const key = x + "," + y; this.pixels.delete(key); this.owners.delete(key); this.authorNames.delete(key); }
  inspectAt(e) {
    const p = this.point(e), key = p.x + "," + p.y, color = this.pixels.get(key);
    if (!color) return;
    this.onInspect({x:p.x,y:p.y,color,userId:this.owners.get(key)||null,username:this.authorNames.get(key)||"Неизвестный игрок"});
  }
  pickAt(e) { const p = this.point(e), color = this.pixels.get(p.x + "," + p.y); if (color) this.onPick?.(color); }
  bind() {
    this.canvas.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      if (this.pointers.size >= 2) {
        const pts = [...this.pointers.values()];
        this.pinch = { distance: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), zoom: this.zoom,
          centerX: (pts[0].x + pts[1].x) / 2, centerY: (pts[0].y + pts[1].y) / 2 };
        this.drag = null; return;
      }
      this.drag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false, button: e.button, pointerType: e.pointerType, longPressed:false };
      if (e.pointerType === "mouse" && e.button === 2) {
        e.preventDefault(); this.inspectAt(e); this.drag = null; return;
      }
      if (e.pointerType !== "mouse" && e.button === 0) {
        const startX=e.clientX,startY=e.clientY;
        this.holdTimer=setTimeout(()=>{
          if(this.drag && !this.drag.moved && this.drag.pointerType!=="mouse"){
            this.drag.longPressed=true; this.inspectAt({clientX:startX,clientY:startY});
          }
        },520);
      }
      if (e.pointerType === "mouse" && e.button === 0) {
        if (this.mode === "picker") this.pickAt(e); else this.paint(this.point(e));
      }
    });
    this.canvas.addEventListener("pointermove", e => {
      const p = this.point(e); this.onPointer(p);
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      if (this.pointers.size >= 2 && this.pinch) {
        const pts = [...this.pointers.values()];
        const distance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const centerX = (pts[0].x + pts[1].x) / 2 - this.canvas.getBoundingClientRect().left;
        const centerY = (pts[0].y + pts[1].y) / 2 - this.canvas.getBoundingClientRect().top;
        const oldView = this.view();
        const worldX = (centerX - oldView.x) / oldView.s, worldY = (centerY - oldView.y) / oldView.s;
        this.zoom = Math.max(.65, Math.min(this.maxZoom, this.pinch.zoom * distance / Math.max(1, this.pinch.distance)));
        const s = this.baseScale() * this.zoom;
        this.offsetX = centerX - worldX * s - (this.canvas.clientWidth - this.width * s) / 2;
        this.offsetY = centerY - worldY * s - (this.canvas.clientHeight - this.height * s) / 2;
        this.draw(); this.onZoom(this.zoom); return;
      }
      if (!this.drag || this.drag.pointerType !== e.pointerType) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      const total = Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY);
      if (this.drag.pointerType !== "mouse" && total > 5) { this.drag.moved = true; clearTimeout(this.holdTimer); this.holdTimer=null; }
      if (this.drag.pointerType === "mouse" && total > 5) { clearTimeout(this.holdTimer); this.holdTimer=null; }
      if (this.drag.longPressed) { this.drag.x=e.clientX; this.drag.y=e.clientY; return; }
      if (this.drag.button === 1 || this.drag.button === 2 || e.buttons === 4 || e.shiftKey || (this.drag.pointerType !== "mouse" && this.drag.moved)) {
        this.offsetX += dx; this.offsetY += dy; this.draw();
      } else if (e.pointerType === "mouse" && e.buttons === 1 && this.mode !== "picker") this.paint(p);
      this.drag.x = e.clientX; this.drag.y = e.clientY;
    });
    const finish = e => {
      clearTimeout(this.holdTimer); this.holdTimer=null;
      if (this.drag && this.drag.pointerType !== "mouse" && this.pointers.size <= 1 && !this.drag.moved && !this.drag.longPressed && this.drag.button === 0) {
        if (this.mode === "picker") this.pickAt(e); else this.paint(this.point(e));
      }
      this.pointers.delete(e.pointerId); this.drag = null; this.pinch = null;
    };
    this.canvas.addEventListener("pointerup", finish);
    this.canvas.addEventListener("pointercancel", finish);
    this.canvas.addEventListener("contextmenu", e => e.preventDefault());
    this.canvas.addEventListener("wheel", e => {
      e.preventDefault(); const r = this.canvas.getBoundingClientRect();
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.12 : .89);
    }, { passive: false });
  }
  zoomAtCenter(factor) { this.zoomAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, factor); }
  zoomAt(x, y, factor) {
    const old = this.view(), worldX = (x - old.x) / old.s, worldY = (y - old.y) / old.s;
    this.zoom = Math.max(.65, Math.min(this.maxZoom, this.zoom * factor));
    const s = this.baseScale() * this.zoom;
    this.offsetX = x - worldX * s - (this.canvas.clientWidth - this.width * s) / 2;
    this.offsetY = y - worldY * s - (this.canvas.clientHeight - this.height * s) / 2;
    this.draw(); this.onZoom(this.zoom);
  }
  resetView() { this.zoom = window.matchMedia("(max-width: 760px)").matches ? 1.5 : 1.0; this.offsetX = this.offsetY = 0; this.draw(); this.onZoom(this.zoom); }
  goTo(x, y) {
    x = Math.max(0, Math.min(this.width - 1, Math.floor(Number(x) || 0)));
    y = Math.max(0, Math.min(this.height - 1, Math.floor(Number(y) || 0)));
    const s = this.baseScale() * this.zoom;
    this.offsetX = this.canvas.clientWidth / 2 - (x + .5) * s - (this.canvas.clientWidth - this.width * s) / 2;
    this.offsetY = this.canvas.clientHeight / 2 - (y + .5) * s - (this.canvas.clientHeight - this.height * s) / 2;
    this.draw();
    this.onPointer({x,y});
    return {x,y};
  }
  get size() { return this.pixels.size; }
  serialize() { return { width: this.width, height: this.height, pixels: [...this.pixels] }; }
  restore(data) {
    if (!data || !Array.isArray(data.pixels)) return;
    this.pixels = new Map(data.pixels.filter(([key, color]) => typeof key === "string" && typeof color === "string"));
    this.owners.clear(); this.authorNames.clear(); this.draw(); this.onChange();
  }
  clear() { this.pixels.clear(); this.owners.clear(); this.pending.clear(); this.draw(); this.onChange(); }
  exportPNG() {
    const out = document.createElement("canvas"); out.width = this.width; out.height = this.height;
    const c = out.getContext("2d"); c.fillStyle = "#123849"; c.fillRect(0, 0, this.width, this.height);
    for (const [key, color] of this.pixels) {
      const comma = key.indexOf(","), x = Number(key.slice(0, comma)), y = Number(key.slice(comma + 1));
      c.fillStyle = color; c.fillRect(x, y, 1, 1);
    }
    const a = document.createElement("a"); a.download = "pixelization-world.png"; a.href = out.toDataURL("image/png"); a.click();
  }
}
