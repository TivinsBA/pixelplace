import { supabase } from "./supabase.js?v=20270102v129";

const timeout = (promise, ms, message) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
  ]).finally(() => clearTimeout(timer));
};

export class SharedPixels {
  constructor(map, user) {
    this.map = map; this.user = user; this.channel = null;
    this.queue = new Map(); this.timer = null; this.pollTimer = null; this.closed = false; this.lastSyncAt = new Date(Date.now() - 1000).toISOString();
    this.loading = true; this.pendingEvents = [];
    this.username = user.user_metadata?.username || "Player";
    this.onPixelCount = () => {};
    this.onGameState = () => {};
    this.onError = error => console.error(error);
    this.pixelHandler = pixel => this.enqueue(pixel);
  }
  async start() {
    this.map.setUserId(this.user.id);
    this.map.onPixel = this.pixelHandler;
    this.channel = supabase.channel("world-pixels")
      .on("postgres_changes", { event: "*", schema: "public", table: "pixel_tiles" }, payload => {
        if (this.loading) this.pendingEvents.push(payload);
        else this.applyRealtime(payload);
      });
    try {
      this.channel.subscribe(status => {
        if (status === "SUBSCRIBED") {
          this.realtimeConnected = true;
          this.onRealtimeStatus?.("online");
        } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
          this.realtimeConnected = false;
          this.onRealtimeStatus?.("offline", new Error("Realtime: " + status));
          console.warn("PixelPlace realtime status:", status);
        }
      });
      let offset = 0;
      const pageSize = 1000;
      while (!this.closed) {
        const query = supabase.from("pixel_tiles").select("x,y,color,user_id,username")
          .order("x", { ascending: true }).order("y", { ascending: true })
          .range(offset, offset + pageSize - 1);
        const { data, error } = await timeout(query, 15000, "Supabase не ответил при загрузке пикселей.");
        if (error) throw error;
        for (const pixel of data || []) this.map.setRemotePixel(pixel.x, pixel.y, pixel.color, pixel.user_id, pixel.username);
        if (!data || data.length < pageSize) break;
        offset += pageSize;
        if (offset > 500000) throw new Error("Слишком много пикселей для одной загрузки. Нужна поэтапная загрузка карты.");
      }
      for (const payload of this.pendingEvents) this.applyRealtime(payload);
      this.pendingEvents = []; this.loading = false;
      this.map.render();
      await this.refreshMyPixelCount();
      this.scheduleRefresh();
      // The map REST query is the essential connection. Realtime is optional:
      // a blocked WebSocket must not leave the whole app in a loading state.
      return () => this.stop();
    } catch (error) {
      this.loading = false;
      await this.stop();
      throw error;
    }
  }
  async refreshMyPixelCount() {
    const { count, error } = await timeout(
      supabase.from("pixel_tiles").select("x", { count: "exact", head: true }).eq("user_id", this.user.id),
      10000, "Не удалось получить статистику профиля."
    );
    if (error) throw error;
    this.onPixelCount?.(count || 0);
  }
  scheduleRefresh() {
    clearTimeout(this.pollTimer);
    if (this.closed) return;
    this.pollTimer = setTimeout(() => this.refreshChanges(), 15000);
  }
  async refreshChanges() {
    if (this.closed || this.loading) return;
    const since = new Date(new Date(this.lastSyncAt).getTime() - 1000).toISOString();
    try {
      let from = 0;
      const pageSize = 1000;
      let newest = this.lastSyncAt;
      while (!this.closed) {
        const { data, error } = await timeout(
          supabase.from("pixel_tiles").select("x,y,color,user_id,username,updated_at")
            .gt("updated_at", since).order("updated_at", { ascending: true })
            .range(from, from + pageSize - 1),
          12000, "Не удалось обновить карту за 12 секунд."
        );
        if (error) throw error;
        for (const pixel of data || []) {
          this.map.setRemotePixel(pixel.x, pixel.y, pixel.color, pixel.user_id, pixel.username);
          if (pixel.updated_at && pixel.updated_at > newest) newest = pixel.updated_at;
        }
        if (!data || data.length < pageSize) break;
        from += pageSize;
      }
      if (newest > this.lastSyncAt) this.lastSyncAt = newest;
      this.map.render();
    } catch (error) {
      console.warn("PixelPlace periodic refresh:", error);
      this.onRealtimeStatus?.("offline", error);
    } finally {
      this.scheduleRefresh();
    }
  }
  applyRealtime(payload) {
    const pixel = payload.new || payload.old;
    if (!pixel) return;
    if (payload.eventType === "DELETE") this.map.deleteRemotePixel(pixel.x, pixel.y);
    else this.map.setRemotePixel(pixel.x, pixel.y, pixel.color, pixel.user_id, pixel.username);
    this.map.render();
  }
  enqueue(pixel) {
    if (this.closed) return;
    this.queue.set(pixel.x + "," + pixel.y, pixel);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 180);
  }
  async restoreTouchedPixels(items) {
    try {
      const filters = items.map(p => `and(x.eq.${p.x},y.eq.${p.y})`).join(",");
      const { data, error } = await supabase.from("pixel_tiles").select("x,y,color,user_id,username").or(filters);
      if (error) throw error;
      const found = new Set((data || []).map(p => p.x + "," + p.y));
      for (const p of items) if (!found.has(p.x + "," + p.y)) this.map.deleteRemotePixel(p.x,p.y);
      for (const p of data || []) this.map.setRemotePixel(p.x,p.y,p.color,p.user_id,p.username);
      this.map.render();
    } catch (restoreError) { console.warn("Could not restore rejected local pixels:",restoreError); }
  }
  async retryItems(items) {
    if (this.closed || !items.length) return;
    for (const item of items) this.queue.set(item.x + "," + item.y, item);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 2500);
  }
  async flush() {
    const items = [...this.queue.values()];
    this.queue.clear();
    if (!items.length || this.closed) return;
    const writes = items.filter(pixel => !pixel.erase);
    const erases = items.filter(pixel => pixel.erase);
    if (writes.length) {
      try {
        const payload = writes.map(pixel => ({ x: pixel.x, y: pixel.y, color: pixel.color }));
        const { data, error } = await timeout(supabase.rpc("place_pixels", { p_pixels: payload }), 15000, "Не удалось опубликовать пиксели: тайм-аут.");
        if (error) throw error;
        this.onGameState?.(data);
      } catch (error) {
        console.error("PixelPlace placement failed:", error);
        const permanent = /недостаточно пикселей|некоррект|неверн|необходимо войти|нужно войти|не более 500/i.test(String(error?.message || ""));
        if (permanent) await this.restoreTouchedPixels(writes);
        else await this.retryItems(writes);
        this.onError(error);
      }
    }
    if (erases.length) {
      try {
        const payload = erases.map(pixel => ({ x: pixel.x, y: pixel.y }));
        const { error } = await timeout(supabase.rpc("erase_pixels", { p_pixels: payload }), 12000, "Не удалось стереть пиксели: тайм-аут.");
        if (error) throw error;
      } catch (error) {
        console.error("PixelPlace erase failed:", error);
        const permanent = /некоррект|неверн|необходимо войти|нужно войти/i.test(String(error?.message || ""));
        if (permanent) await this.restoreTouchedPixels(erases);
        else await this.retryItems(erases);
        this.onError(error);
      }
    }
    if (writes.length || erases.length) {
      try { await this.refreshMyPixelCount(); }
      catch (error) { console.warn("PixelPlace pixel count refresh:",error); }
    }
  }
  async clearMine() {
    const { error } = await timeout(supabase.rpc("clear_my_pixels"), 15000, "Удаление не ответило вовремя.");
    if (error) throw error;
    for (const [key, owner] of this.map.owners) if (owner === this.user.id) {
      this.map.pixels.delete(key); this.map.owners.delete(key);
    }
    this.map.render();
    this.onPixelCount?.(0);
  }
  async stop() {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.timer); clearTimeout(this.pollTimer); this.queue.clear();
    if (this.map.onPixel === this.pixelHandler) this.map.onPixel = () => {};
    if (this.channel) {
      try { await timeout(supabase.removeChannel(this.channel), 4000, ""); } catch {}
      this.channel = null;
    }
  }
}
