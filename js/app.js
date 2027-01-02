import "./auth.js?v=20270102v134";
import { GameSystem } from "./game.js?v=20270102v134";
import { WorldMap } from "./world-map.js?v=20270102v134";
import { COLORS } from "./palette.js?v=20270102v134";
import { SharedPixels } from "./shared-pixels.js?v=20270102v134";
import { supabase } from "./supabase.js?v=20270102v134";

const $ = id => document.getElementById(id);
window.addEventListener("error", event => {
  const status = $("connection-status");
  if (status) {
    status.textContent = "Ошибка приложения";
    status.dataset.state = "offline";
    console.error("Pixelization runtime error:", event.error || event.message);
  }
});
window.addEventListener("unhandledrejection", event => {
  const status = $("connection-status");
  if (status) {
    status.textContent = "Ошибка приложения";
    status.dataset.state = "offline";
    console.error("Pixelization async error:", event.reason);
  }
});
const map = new WorldMap($("world-canvas"), { width: 12000, height: 12000 });
const game = new GameSystem(map);
window.pixelplaceGame = game;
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
  const status = $("connection-status");
  if (!status) { console.error("Pixelization: отсутствует #connection-status"); return; }
  status.textContent = text;
  status.dataset.state = state;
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
map.onChange = () => {
  refresh();
  map.setPendingLimit(game.getAvailablePixels());
  const count = map.pending.size;
  if ($("pending-count")) $("pending-count").textContent = count.toLocaleString("ru-RU");
  if ($("commit-pixels")) $("commit-pixels").disabled = count === 0;
  if ($("cancel-pixels")) $("cancel-pixels").disabled = count === 0;
  if ($("undo-pixel")) $("undo-pixel").disabled = count === 0;
  if ($("available-count")) $("available-count").textContent = game.getAvailablePixels().toLocaleString("ru-RU");
};
map.setPendingLimit(game.getAvailablePixels());
map.onPointer = ({ x, y }) => {
  $("coordinates").textContent = `X ${String(x).padStart(3, "0")} · Y ${String(y).padStart(3, "0")}`;
  $("stat-coords").textContent = x + ", " + y;
};
map.onZoom = zoom => {
  const label = Math.round(zoom * 100) + "%";
  $("zoom-label").textContent = label;
  if ($("footer-zoom")) $("footer-zoom").textContent = label;
};
map.onZoom(map.zoom);
map.onInspect = info => {
  const card=$("pixel-author-card"); if(!card)return;
  const name=$("pixel-author-name");
  name.textContent=info.username||"Неизвестный игрок";
  name.dataset.userId=info.userId||"";
  name.disabled=!info.userId;
  $("pixel-author-meta").textContent=`X ${info.x} · Y ${info.y} · ${info.color.toUpperCase()}`;
  card.hidden=false; clearTimeout(window.pixelAuthorTimer);
  window.pixelAuthorTimer=setTimeout(()=>{card.hidden=true;},7000);
};
$("pixel-author-name")?.addEventListener("click",e=>{
  const userId=e.currentTarget.dataset.userId;
  if(!userId)return;
  clearTimeout(window.pixelAuthorTimer);
  $("pixel-author-card").hidden=true;
  window.dispatchEvent(new CustomEvent("pixelplace:inspect-player",{detail:{userId,username:e.currentTarget.textContent.trim()}}));
});
map.onPick = hex => {
  const index = COLORS.findIndex(color => color.hex.toLowerCase() === hex.toLowerCase());
  if (index >= 0) setColor(index);
};
$("undo-pixel")?.addEventListener("click", () => map.undoPendingPixel());
$("tool-draw").addEventListener("click", () => setMode("draw"));
$("tool-erase").addEventListener("click", () => setMode("erase"));
$("tool-picker").addEventListener("click", () => setMode("picker"));
$("zoom-in").addEventListener("click", () => map.zoomAtCenter(1.25));
$("zoom-out").addEventListener("click", () => map.zoomAtCenter(.8));
$("zoom-home").addEventListener("click", () => map.resetView());
$("grid-toggle")?.addEventListener("click", e => {
  const button=e.currentTarget, visible=button.getAttribute("aria-pressed")!=="true";
  map.setGridVisible(visible);
  button.setAttribute("aria-pressed",String(visible));
  button.classList.toggle("active",visible);
  button.title=visible?"Скрыть сетку":"Показать сетку";
});
const fullscreenButton=$("fullscreen-toggle");
fullscreenButton?.addEventListener("click",async()=>{
  try{
    if(document.fullscreenElement) await document.exitFullscreen();
    else await $("app").requestFullscreen();
  }catch(error){toast("Полный экран недоступен в этом браузере.","error");}
});
document.addEventListener("fullscreenchange",()=>{
  if(fullscreenButton){
    const active=Boolean(document.fullscreenElement);
    fullscreenButton.classList.toggle("active",active);
    fullscreenButton.title=active?"Выйти из полного экрана":"Полный экран";
    fullscreenButton.setAttribute("aria-label",active?"Выйти из полного экрана":"Полный экран");
  }
  map.resize();
});
document.addEventListener("keydown",e=>{
  const target=e.target;
  if(target?.matches?.("input,textarea,select,[contenteditable=true]"))return;
  if(e.ctrlKey||e.metaKey){
    if(e.key.toLowerCase()==="z"){e.preventDefault();map.undoPendingPixel();}
    return;
  }
  if(e.altKey)return;
  const key=e.key.toLowerCase();
  if(key==="b")setMode("draw");
  else if(key==="e")setMode("erase");
  else if(key==="i")setMode("picker");
  else if(key==="+"||key==="=")map.zoomAtCenter(1.2);
  else if(key==="-")map.zoomAtCenter(.83);
  else if(key==="0")map.resetView();
});
$("go-coordinates").addEventListener("click", () => { const x=Number($("coord-x").value), y=Number($("coord-y").value); if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=map.width||y>=map.height){toast("Координаты должны быть целыми числами от 0 до 11999.","error");return;} map.goTo(x,y); toast("Переход к X "+x+" · Y "+y,"success"); });
$("commit-pixels").addEventListener("click", () => {
  const count = [...map.pending.values()].filter(pixel => !pixel.erase).length;
  if (!count) return;
  const available = game.getAvailablePixels();
  map.setPendingLimit(available);
  if (count > available) return toast("Недостаточно пикселей. Доступно: " + available + ".", "error");
  if (!confirm("Закрасить выбранные пиксели? Будет опубликовано: " + count.toLocaleString("ru-RU") + ".")) return;
  if (!shared) return toast("Карта ещё не подключена. Пиксели пока не опубликованы.", "error");
  const committed = map.commitPending();
  toast("Отправлено на общую карту: " + committed.toLocaleString("ru-RU") + " пикс.", "success");
});
$("cancel-pixels").addEventListener("click", () => {
  const count = map.cancelPending();
  toast("Выбор отменён (" + count.toLocaleString("ru-RU") + ").");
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
    Promise.resolve(promise),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
  ]).finally(() => clearTimeout(timer));
};
async function connectSession(session) {
  if (!session?.user?.id) {
    connectionGeneration++;
    connectionUserId = null;
    connectionTask = null;
    const previous = shared; shared = null;
    if (previous) await previous.stop();
    void game.setUser(null);
    setConnection("Войди, чтобы рисовать", "offline");
    return;
  }

  const userId = session.user.id;
  if (shared && !shared.closed && shared.user.id === userId) {
    setConnection(shared.realtimeConnected ? "Общая карта онлайн" : "Карта загружена · синхронизация", "online");
    return;
  }
  if (connectionTask && connectionUserId === userId) return connectionTask;

  const generation = ++connectionGeneration;
  connectionUserId = userId;
  setConnection("Подключаем аккаунт к карте…", "loading");

  const task = (async () => {
    const previous = shared;
    shared = null;
    if (previous) {
      try { await bounded(previous.stop(), 5000, "Не удалось закрыть старое подключение."); }
      catch (stopError) { console.warn("Pixelization: старое подключение не закрылось вовремя", stopError); }
    }

    const instance = new SharedPixels(map, session.user);
    instance.onError = error => toast("Не удалось сохранить пиксели: " + error.message, "error");
    instance.onGameState = state => game.setState(state);
    instance.onPixelCount = count => { const node=$("profile-pixels"); if(node) node.textContent=count.toLocaleString("ru-RU"); };
    instance.onRealtimeStatus = (state, error) => {
      if (generation !== connectionGeneration) return;
      if (state === "online") setConnection("Общая карта онлайн", "online");
      else if (error) console.warn("Pixelization realtime:", error.message);
    };

    setConnection("Загружаем пиксели карты…", "loading");
    try {
      await bounded(instance.start(), 20000, "Supabase не загрузил пиксели за 20 секунд. Проверь подключение и доступ к pixel_tiles.");
      if (generation !== connectionGeneration) {
        await instance.stop();
        return;
      }
      shared = instance;
      void game.setUser(session.user);
      setConnection(instance.realtimeConnected ? "Общая карта онлайн" : "Карта загружена · синхронизация", "online");
      toast("Карта загружена. Можно рисовать.", "success");
    } catch (error) {
      console.error("Pixelization sync error:", error);
      await instance.stop();
      if (generation !== connectionGeneration) return;
      if (shared === instance) shared = null;
      setConnection("Карта не подключилась: " + (error.message || "ошибка"), "offline");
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
  setTimeout(() => { void connectSession(session); }, 0);
});
window.addEventListener("pixelplace:session", event => {
  setTimeout(() => { void connectSession(event.detail || null); }, 0);
});

setConnection("Проверяем аккаунт…", "loading");
try {
  const { data, error } = await bounded(
    supabase.auth.getSession(), 10000, "Supabase не ответил при проверке аккаунта."
  );
  if (error) throw error;
  await connectSession(data?.session || null);
} catch (error) {
  console.error("Pixelization session error:", error);
  setConnection("Ошибка проверки аккаунта", "offline");
  toast("Не удалось проверить аккаунт: " + error.message, "error");
}
refresh();
