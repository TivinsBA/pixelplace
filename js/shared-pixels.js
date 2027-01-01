import { supabase } from "./supabase.js";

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
    this.queue = new Map(); this.timer = null; this.closed = false;
    this.loading = true; this.pendingEvents = [];
    this.username = user.user_metadata?.username || "Player";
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
      const channelReady = timeout(new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) { settled = true; reject(new Error("Realtime не ответил за 12 секунд. Проверь публикацию таблицы pixel_tiles.")); }
        }, 12000);
        this.channel.subscribe(status => {
          if (status === "SUBSCRIBED" && !settled) { settled = true; clearTimeout(timer); resolve(null); }
          else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status) && !settled) {
            settled = true; clearTimeout(timer); reject(new Error("Realtime: " + status + ". Проверь настройки Supabase Realtime."));
          }
        });
      }), 13000, "Истекло время подключения к realtime.").then(() => null).catch(error => error);
      let offset = 0;
      const pageSize = 1000;
      while (!this.closed) {
        const query = supabase.from("pixel_tiles").select("x,y,color,user_id")
          .order("x", { ascending: true }).order("y", { ascending: true })
          .range(offset, offset + pageSize - 1);
        const { data, error } = await timeout(query, 15000, "Supabase не ответил при загрузке пикселей.");
        if (error) throw error;
        for (const pixel of data || []) this.map.setRemotePixel(pixel.x, pixel.y, pixel.color, pixel.user_id);
        if (!data || data.length < pageSize) break;
        offset += pageSize;
        if (offset > 500000) throw new Error("Слишком много пикселей для одной загрузки. Нужна поэтапная загрузка карты.");
      }
      for (const payload of this.pendingEvents) this.applyRealtime(payload);
      this.pendingEvents = []; this.loading = false;
      this.map.render();
      const realtimeError = await channelReady;
      if (realtimeError) throw realtimeError;
      return () => this.stop();
    } catch (error) {
      this.loading = false;
      await this.stop();
      throw error;
    }
  }
  applyRealtime(payload) {
    const pixel = payload.new || payload.old;
    if (!pixel) return;
    if (payload.eventType === "DELETE") this.map.deleteRemotePixel(pixel.x, pixel.y);
    else this.map.setRemotePixel(pixel.x, pixel.y, pixel.color, pixel.user_id);
    this.map.render();
  }
  enqueue(pixel) {
    if (this.closed) return;
    this.queue.set(pixel.x + "," + pixel.y, pixel);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 180);
  }
  async flush() {
    const items = [...this.queue.values()];
    this.queue.clear();
    if (!items.length || this.closed) return;
    const writes = items.filter(pixel => !pixel.erase);
    const erases = items.filter(pixel => pixel.erase);
    try {
      if (writes.length) {
        const rows = writes.map(pixel => ({ x: pixel.x, y: pixel.y, color: pixel.color, user_id: this.user.id, username: this.username }));
        const { error } = await timeout(supabase.from("pixel_tiles").upsert(rows, { onConflict: "x,y" }), 12000, "Не удалось сохранить пиксели: тайм-аут.");
        if (error) throw error;
      }
      for (const pixel of erases) {
        const { error } = await timeout(supabase.from("pixel_tiles").delete()
          .eq("x", pixel.x).eq("y", pixel.y).eq("user_id", this.user.id), 10000, "Не удалось стереть пиксель: тайм-аут.");
        if (error) throw error;
      }
    } catch (error) {
      console.error("PixelPlace pixel sync failed:", error);
      if (!this.closed) {
        for (const item of items) this.queue.set(item.x + "," + item.y, item);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.flush(), 2500);
      }
      this.onError(error);
    }
  }
  async clearMine() {
    const { error } = await timeout(supabase.from("pixel_tiles").delete().eq("user_id", this.user.id), 15000, "Удаление не ответило вовремя.");
    if (error) throw error;
    for (const [key, owner] of this.map.owners) if (owner === this.user.id) {
      this.map.pixels.delete(key); this.map.owners.delete(key);
    }
    this.map.render();
  }
  async stop() {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.timer); this.queue.clear();
    if (this.map.onPixel === this.pixelHandler) this.map.onPixel = () => {};
    if (this.channel) {
      try { await timeout(supabase.removeChannel(this.channel), 4000, ""); } catch {}
      this.channel = null;
    }
  }
}
