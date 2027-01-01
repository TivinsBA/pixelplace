import { supabase } from "./supabase.js";

export class SharedPixels {
  constructor(map, user) {
    this.map = map;
    this.user = user;
    this.channel = null;
    this.queue = new Map();
    this.timer = null;
    this.username = user.user_metadata?.username || "Player";
    this.closed = false;
  }
  async start() {
    const { data, error } = await supabase
      .from("pixel_tiles")
      .select("x,y,color,user_id")
      .limit(100000);
    if (error) throw error;
    for (const pixel of data || []) {
      this.map.setRemotePixel(pixel.x, pixel.y, pixel.color, pixel.user_id);
    }
    this.map.render();
    this.channel = supabase.channel("world-pixels")
      .on("postgres_changes", { event: "*", schema: "public", table: "pixel_tiles" }, payload => {
        const pixel = payload.new || payload.old;
        if (!pixel) return;
        if (payload.eventType === "DELETE") this.map.deleteRemotePixel(pixel.x, pixel.y);
        else this.map.setRemotePixel(pixel.x, pixel.y, pixel.color, pixel.user_id);
        this.map.render();
      })
      .subscribe(status => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("PixelPlace realtime status:", status);
        }
      });
    this.map.setUserId(this.user.id);
    this.map.onPixel = pixel => this.enqueue(pixel);
    return () => this.stop();
  }
  enqueue(pixel) {
    const key = pixel.x + "," + pixel.y;
    this.queue.set(key, pixel);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 160);
  }
  async flush() {
    const items = [...this.queue.values()];
    this.queue.clear();
    if (!items.length || this.closed) return;
    const writes = items.filter(pixel => !pixel.erase);
    const erases = items.filter(pixel => pixel.erase);
    try {
      if (writes.length) {
        const rows = writes.map(pixel => ({
          x: pixel.x, y: pixel.y, color: pixel.color,
          user_id: this.user.id, username: this.username
        }));
        const { error } = await supabase.from("pixel_tiles").upsert(rows, { onConflict: "x,y" });
        if (error) throw error;
      }
      for (const pixel of erases) {
        const { error } = await supabase.from("pixel_tiles")
          .delete().eq("x", pixel.x).eq("y", pixel.y).eq("user_id", this.user.id);
        if (error) throw error;
      }
    } catch (error) {
      console.error("PixelPlace pixel sync failed:", error);
      if (typeof this.map.showMessage === "function") this.map.showMessage("Ошибка синхронизации: " + error.message);
    }
  }
  async clearMine() {
    const { error } = await supabase.from("pixel_tiles").delete().eq("user_id", this.user.id);
    if (error) throw error;
  }
  async stop() {
    this.closed = true;
    clearTimeout(this.timer);
    if (this.channel) await supabase.removeChannel(this.channel);
  }
}
