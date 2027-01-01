const GEO_URL = new URL("../assets/world-countries.geojson", import.meta.url);
export class WorldMap {
  constructor(canvas, { width = 720, height = 360 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    if (!this.ctx) throw new Error("Браузер не смог создать холст карты.");
    this.width = width; this.height = height;
    this.pixels = new Map(); this.owners = new Map(); this.pending = new Map(); this.userId = null;
    this.zoom = window.matchMedia("(max-width: 760px)").matches ? 2.15 : 1.35; this.offsetX = 0; this.offsetY = 0;
    this.color = "#18212B"; this.mode = "draw"; this.brush = 1;
    this.drag = null; this.pointers = new Map(); this.pinch = null;
    this.countries = []; this.geoReady = false; this.geoError = null;
    this.onChange = () => {}; this.onPointer = () => {}; this.onZoom = () => {};
    this.onPixel = () => {}; this.onPick = () => {};
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.bind(); this.resize();
    this.loadGeography();
  }
  async loadGeography() {
    try {
      const response = await fetch(GEO_URL, { cache: "force-cache" });
      if (!response.ok) throw new Error("Не удалось загрузить географию карты (" + response.status + ").");
      const data = await response.json();
      if (!data || !Array.isArray(data.features)) throw new Error("Файл географии карты повреждён.");
      this.countries = data.features.filter(f => f.geometry && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon"));
      this.geoReady = true; this.draw();
    } catch (error) {
      this.geoError = error; console.error("PixelPlace geography:", error);
      this.draw();
    }
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(r.width * d));
    this.canvas.height = Math.max(1, Math.round(r.height * d));
    this.dpr = d; this.draw();
  }
  baseScale() { return Math.min(this.canvas.clientWidth / this.width, this.canvas.clientHeight / this.height); }
  view() {
    const s = this.baseScale() * this.zoom;
    return { s, x: (this.canvas.clientWidth - this.width * s) / 2 + this.offsetX, y: (this.canvas.clientHeight - this.height * s) / 2 + this.offsetY };
  }
  geoPoint(lon, lat) { return [(lon + 180) / 360 * this.width, (90 - lat) / 180 * this.height]; }
  traceRing(ctx, ring) {
    if (!ring?.length) return;
    ring.forEach(([lon, lat], i) => {
      const [x, y] = this.geoPoint(lon, lat);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }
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
    c.strokeStyle = "rgba(132,190,192,.16)"; c.lineWidth = .55 / this.zoom;
    for (let lon = -180; lon <= 180; lon += 30) {
      const x = (lon + 180) / 360 * this.width;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, this.height); c.stroke();
    }
    for (let lat = -60; lat <= 90; lat += 30) {
      const y = (90 - lat) / 180 * this.height;
      c.beginPath(); c.moveTo(0, y); c.lineTo(this.width, y); c.stroke();
    }
    if (this.geoReady) {
      c.fillStyle = "#668b78"; c.strokeStyle = "rgba(183,211,174,.75)";
      c.lineWidth = .55 / this.zoom;
      for (const feature of this.countries) {
        const geometry = feature.geometry;
        const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
        for (const polygon of polygons) {
          c.beginPath();
          for (const ring of polygon) this.traceRing(c, ring);
          try { c.fill("evenodd"); } catch { c.fill(); }
          c.stroke();
        }
      }
    } else {
      c.fillStyle = "#e3c18b"; c.font = "7px sans-serif";
      c.fillText(this.geoError ? "Не удалось загрузить контуры стран" : "Загрузка карты мира…", 12, 20);
    }
    if (this.zoom >= 2.5) {
      c.strokeStyle = "rgba(190,220,220,.16)"; c.lineWidth = .35 / this.zoom;
      for (let x = 0; x <= this.width; x++) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, this.height); c.stroke(); }
      for (let y = 0; y <= this.height; y++) { c.beginPath(); c.moveTo(0, y); c.lineTo(this.width, y); c.stroke(); }
    }
    for (const [key, color] of this.pixels) {
      const comma = key.indexOf(","), x = Number(key.slice(0, comma)), y = Number(key.slice(comma + 1));
      c.fillStyle = color; c.fillRect(x, y, 1, 1);
    }
    // Pending pixels are a local preview only; they are not saved or broadcast.
    for (const [key, pixel] of this.pending) {
      const comma = key.indexOf(","), x = Number(key.slice(0, comma)), y = Number(key.slice(comma + 1));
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
  setColor(color) { this.color = color; }
  setMode(mode) { this.mode = mode; }
  setBrush(size) { this.brush = Math.max(1, Math.min(8, Number(size) || 1)); }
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
  cancelPending() {
    const count = this.pending.size;
    this.pending.clear();
    this.draw(); this.onChange();
    return count;
  }
  render() { this.draw(); this.onChange(); }
  setUserId(id) { this.userId = id; }
  setRemotePixel(x, y, color, userId = null) {
    const key = x + "," + y; this.pixels.set(key, color);
    if (userId) this.owners.set(key, userId); else this.owners.delete(key);
  }
  deleteRemotePixel(x, y) { const key = x + "," + y; this.pixels.delete(key); this.owners.delete(key); }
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
      this.drag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false, button: e.button, pointerType: e.pointerType };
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
        this.zoom = Math.max(.65, Math.min(12, this.pinch.zoom * distance / Math.max(1, this.pinch.distance)));
        const s = this.baseScale() * this.zoom;
        this.offsetX = centerX - worldX * s - (this.canvas.clientWidth - this.width * s) / 2;
        this.offsetY = centerY - worldY * s - (this.canvas.clientHeight - this.height * s) / 2;
        this.draw(); this.onZoom(this.zoom); return;
      }
      if (!this.drag || this.drag.pointerType !== e.pointerType) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      const total = Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY);
      if (this.drag.pointerType !== "mouse" && total > 5) this.drag.moved = true;
      if (this.drag.button === 1 || this.drag.button === 2 || e.buttons === 4 || e.shiftKey || (this.drag.pointerType !== "mouse" && this.drag.moved)) {
        this.offsetX += dx; this.offsetY += dy; this.draw();
      } else if (e.pointerType === "mouse" && e.buttons === 1 && this.mode !== "picker") this.paint(p);
      this.drag.x = e.clientX; this.drag.y = e.clientY;
    });
    const finish = e => {
      if (this.drag && this.drag.pointerType !== "mouse" && this.pointers.size <= 1 && !this.drag.moved && this.drag.button === 0) {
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
    this.zoom = Math.max(.65, Math.min(12, this.zoom * factor));
    const s = this.baseScale() * this.zoom;
    this.offsetX = x - worldX * s - (this.canvas.clientWidth - this.width * s) / 2;
    this.offsetY = y - worldY * s - (this.canvas.clientHeight - this.height * s) / 2;
    this.draw(); this.onZoom(this.zoom);
  }
  resetView() { this.zoom = 1; this.offsetX = this.offsetY = 0; this.draw(); this.onZoom(this.zoom); }
  get size() { return this.pixels.size; }
  serialize() { return { width: this.width, height: this.height, pixels: [...this.pixels] }; }
  restore(data) {
    if (!data || !Array.isArray(data.pixels)) return;
    this.pixels = new Map(data.pixels.filter(([key, color]) => typeof key === "string" && typeof color === "string"));
    this.owners.clear(); this.draw(); this.onChange();
  }
  clear() { this.pixels.clear(); this.owners.clear(); this.pending.clear(); this.draw(); this.onChange(); }
  exportPNG() {
    const out = document.createElement("canvas"); out.width = this.width; out.height = this.height;
    const c = out.getContext("2d"); c.fillStyle = "#123849"; c.fillRect(0, 0, this.width, this.height);
    if (this.geoReady) for (const feature of this.countries) {
      const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
      c.fillStyle = "#668b78"; c.strokeStyle = "#b7d3ae"; c.lineWidth = .45;
      for (const polygon of polygons) {
        c.beginPath(); for (const ring of polygon) this.traceRing(c, ring);
        try { c.fill("evenodd"); } catch { c.fill(); } c.stroke();
      }
    }
    for (const [key, color] of this.pixels) {
      const comma = key.indexOf(","), x = Number(key.slice(0, comma)), y = Number(key.slice(comma + 1));
      c.fillStyle = color; c.fillRect(x, y, 1, 1);
    }
    const a = document.createElement("a"); a.download = "pixelplace-world.png"; a.href = out.toDataURL("image/png"); a.click();
  }
}
