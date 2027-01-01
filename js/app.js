import "./auth.js?v=20270105";
import { WorldMap } from "./world-map.js?v=20270105";
import { COLORS } from "./palette.js?v=20270105";
import { SharedPixels } from "./shared-pixels.js?v=20270105";
import { supabase } from "./supabase.js?v=20270105";

const $ = id => document.getElementById(id);
const map = new WorldMap($("world-canvas"), { width: 720, height: 360 });
let selected = 0, mode = "draw", shared = null;

function toast(message, type = "info") {
  let node = $("app-toast");
  if (!node) {
    node = document.createElement("div");
    node.id = "app-toast";
    node.className = "app-toast";
    node.setAttribute("role", "status");
    document.body.append(node);
  }
  node.textContent = message;
  node.dataset.type = type;
  node.classList.add("visible");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("visible"), 3200);
}
function setMode(next) {
  mode = next;
  map.setMode(next);
  $("tool-draw").classList.toggle("active", next === "draw");
  $("tool-erase").classList.toggle("active", next === "erase");
  $("tool-picker").classList.toggle("active", next === "picker");
  $("stat-mode").textContent = next === "draw" ? "Рисование" : next === "erase" ? "Ластик" : "Пипетка";
}
function setColor(index) {
  selected = index;
  const color = COLORS[index];
  map.setColor(color.hex);
  $("selected-swatch").style.background = color.hex;
  $("selected-color-name").textContent = color.name;
  $("selected-hex").textContent = color.hex;
  document.querySelectorAll(".swatch").forEach((el, i) => {
    el.classList.toggle("selected", i === index);
    el.setAttribute("aria-pressed", String(i === index));
  });
}
function refresh() {
  const count = map.size;
  $("pixel-count").textContent = count.toLocaleString("ru-RU") + " пикселей";
  $("stat-pixels").textContent = count.toLocaleString("ru-RU");
}
function setConnection(text, state = "online") {
  $("connection-status").textContent = text;
  $("connection-status").dataset.state = state;
}
COLORS.forEach((color, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "swatch";
  button.style.background = color.hex;
  button.title = color.name + " " + color.hex;
  button.setAttribute("aria-label", "Цвет " + color.name);
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => setColor(index));
  $("palette").append(button);
});
setColor(0);
map.onChange = refresh;
map.onPointer = ({ x, y }) => {
  $("coordinates").textContent = `X ${String(x).padStart(3, "0")} · Y ${String(y).padStart(3, "0")}`;
  $("stat-coords").textContent = x + ", " + y;
};
map.onZoom = zoom => {
  const label = Math.round(zoom * 100) + "%";
  $("zoom-label").textContent = label;
  if ($("footer-zoom")) $("footer-zoom").textContent = label;
};
map.onPick = hex => {
  const index = COLORS.findIndex(color => color.hex.toLowerCase() === hex.toLowerCase());
  if (index >= 0) setColor(index);
};
$("tool-draw").addEventListener("click", () => setMode("draw"));
$("tool-erase").addEventListener("click", () => setMode("erase"));
$("tool-picker").addEventListener("click", () => setMode("picker"));
$("zoom-in").addEventListener("click", () => map.zoomAtCenter(1.25));
$("zoom-out").addEventListener("click", () => map.zoomAtCenter(.8));
$("zoom-home").addEventListener("click", () => map.resetView());
$("brush-size").addEventListener("input", event => {
  const size = Number(event.target.value);
  $("brush-value").textContent = size + " px";
  map.setBrush(size);
});
$("export-map").addEventListener("click", () => map.exportPNG());
$("clear-own").addEventListener("click", async () => {
  if (!shared) return toast("Сначала подключись к аккаунту.", "error");
  if (!confirm("Удалить все пиксели, которые ты разместил?")) return;
  const button = $("clear-own");
  button.disabled = true;
  try {
    await shared.clearMine();
    toast("Твои пиксели удалены.", "success");
  } catch (error) {
    toast("Не удалось очистить пиксели: " + error.message, "error");
  } finally { button.disabled = false; }
});
map.setColor(COLORS[0].hex);
setMode("draw");
map.setBrush(1);
function setupDock(panelId, toggleId, closeId, side) {
  const panel = $(panelId);
  const toggle = $(toggleId);
  const close = $(closeId);
  const setOpen = open => {
    panel.classList.toggle("is-hidden", !open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", (open ? "Скрыть " : "Показать ") + (side === "left" ? "палитру" : "инструменты"));
    toggle.title = open ? "Скрыть панель" : "Показать панель";
    toggle.classList.toggle("is-out", !open);
  };
  toggle.addEventListener("click", () => setOpen(panel.classList.contains("is-hidden")));
  close.addEventListener("click", () => setOpen(false));
  setOpen(true);
}
setupDock("palette-panel", "palette-toggle", "palette-close", "left");
setupDock("tools-panel", "tools-toggle", "tools-close", "right");

let connectionTask = null;
let connectionUserId = null;
let connectionGeneration = 0;
const bounded = (promise, ms, message) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
  ]).finally(() => clearTimeout(timer));
};
async function connectSession(session) {
  if (!session) {
    connectionGeneration++;
    connectionUserId = null;
    const previous = shared; shared = null;
    if (previous) await previous.stop();
    setConnection("Войди, чтобы рисовать", "offline");
    return;
  }
  const userId = session.user.id;
  if (shared && !shared.closed && shared.user.id === userId) return;
  if (connectionTask && connectionUserId === userId) return connectionTask;
  const generation = ++connectionGeneration;
  connectionUserId = userId;
  const task = (async () => {
    const previous = shared; shared = null;
    if (previous) await previous.stop();
    const instance = new SharedPixels(map, session.user);
    shared = instance;
    instance.onError = error => toast("Не удалось сохранить пиксели: " + error.message, "error");
    instance.onRealtimeStatus = (state, error) => {
      if (state === "online") setConnection("Общая карта онлайн", "online");
      else if (error) console.warn("PixelPlace realtime:", error.message);
    };
    setConnection("Загружаем карту…", "loading");
    try {
      await bounded(instance.start(), 45000, "Загрузка общей карты заняла больше 45 секунд. Проверь Supabase и интернет.");
      if (generation !== connectionGeneration) { await instance.stop(); return; }
      setConnection(instance.realtimeConnected ? "Общая карта онлайн" : "Карта загружена · синхронизация", "online");
    } catch (error) {
      console.error("PixelPlace sync error:", error);
      await instance.stop();
      if (generation !== connectionGeneration) return;
      if (shared === instance) shared = null;
      setConnection("Нет соединения", "offline");
      toast("Карта не подключилась: " + (error.message || "неизвестная ошибка"), "error");
    }
  })();
  connectionTask = task;
  try { await task; }
  finally {
    if (generation === connectionGeneration) {
      connectionTask = null;
      connectionUserId = null;
    }
  }
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === "INITIAL_SESSION") return;
  setTimeout(() => { connectSession(session); }, 0);
});
try {
  const { data: { session }, error } = await bounded(
    supabase.auth.getSession(), 10000, "Supabase не ответил при проверке аккаунта."
  );
  if (error) throw error;
  await connectSession(session);
} catch (error) {
  console.error("PixelPlace session error:", error);
  setConnection("Ошибка подключения", "offline");
  toast("Не удалось проверить аккаунт: " + error.message, "error");
}
refresh();
