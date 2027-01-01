import { WorldMap } from "./world-map.js";
import { COLORS } from "./palette.js";
import { requireSession } from "./auth.js";
import { SharedPixels } from "./shared-pixels.js";
import { supabase } from "./supabase.js";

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

async function connectSession(session) {
  if (!session) {
    if (shared) await shared.stop();
    shared = null;
    setConnection("Войди, чтобы рисовать", "offline");
    return;
  }
  if (shared && shared.user.id === session.user.id) return;
  if (shared) await shared.stop();
  shared = new SharedPixels(map, session.user);
  shared.onError = error => toast("Ошибка синхронизации: " + error.message, "error");
  setConnection("Загрузка карты…", "loading");
  try {
    await shared.start();
    setConnection("Общая карта онлайн", "online");
  } catch (error) {
    console.error("PixelPlace sync error:", error);
    await shared.stop();
    shared = null;
    setConnection("Нет соединения", "offline");
    toast("Не удалось подключиться к общей карте: " + error.message, "error");
  }
}

supabase.auth.onAuthStateChange((_event, session) => {
  setTimeout(() => { connectSession(session); }, 0);
});
await requireSession();
const { data: { session } } = await supabase.auth.getSession();
await connectSession(session);
refresh();
