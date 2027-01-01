import { WorldMap } from "./world-map.js";
import { COLORS } from "./palette.js";
const $=id=>document.getElementById(id);
const map=new WorldMap($("world-canvas"),{width:720,height:360});
let selected=0,mode="draw",brush=1;
function setMode(next){mode=next; $("tool-draw").classList.toggle("active",mode==="draw");$("tool-erase").classList.toggle("active",mode==="erase");$("tool-picker").classList.toggle("active",mode==="picker");$("stat-mode").textContent=mode==="draw"?"Рисование":mode==="erase"?"Ластик":"Пипетка";}
function setColor(i){selected=i;const c=COLORS[i];map.setColor(c.hex);$("selected-swatch").style.background=c.hex;$("selected-color-name").textContent=c.name;$("selected-hex").textContent=c.hex;document.querySelectorAll(".swatch").forEach((el,n)=>el.classList.toggle("selected",n===i));}
function refresh(){const n=map.size;$("pixel-count").textContent=n+" пикселей";$("stat-pixels").textContent=n.toLocaleString("ru-RU");}
const palette=$("palette");COLORS.forEach((c,i)=>{const b=document.createElement("button");b.className="swatch";b.style.background=c.hex;b.title=c.name;b.setAttribute("aria-label",c.name);b.addEventListener("click",()=>setColor(i));palette.append(b)});setColor(0);
map.onChange=refresh;map.onPointer=({x,y})=>{$("coordinates").textContent=`X ${String(x).padStart(3,"0")} · Y ${String(y).padStart(3,"0")}`;$("stat-coords").textContent=x+", "+y;};
map.onZoom=z=>{$("zoom-label").textContent=Math.round(z*100)+"%";$("footer-zoom").textContent=Math.round(z*100)+"%";};
map.setColor(COLORS[selected].hex);map.setMode(mode);map.onPick=hex=>{const i=COLORS.findIndex(c=>c.hex.toLowerCase()===hex.toLowerCase());if(i>=0)setColor(i)};
$("tool-draw").onclick=()=>{setMode("draw");map.setMode(mode)};$("tool-erase").onclick=()=>{setMode("erase");map.setMode(mode)};$("tool-picker").onclick=()=>{setMode("picker");map.setMode(mode)};
$("zoom-in").onclick=()=>map.zoomAtCenter(1.25);$("zoom-out").onclick=()=>map.zoomAtCenter(.8);$("zoom-home").onclick=()=>map.resetView();
$("brush-size").oninput=e=>{brush=+e.target.value;$("brush-value").textContent=brush+" px";map.setBrush(brush)};
$("save-map").onclick=()=>{try{localStorage.setItem("pixelplace-world-v2",JSON.stringify(map.serialize()));$("save-map").querySelector("span").textContent="Сохранено ✓";setTimeout(()=>$("save-map").querySelector("span").textContent="Сохранить карту",1600)}catch(e){alert("Не удалось сохранить карту: недостаточно места в браузере.")}};
$("export-map").onclick=()=>map.exportPNG();$("clear-map").onclick=()=>{if(confirm("Очистить все пиксели на карте?")){map.clear();refresh()}};
try{const saved=localStorage.getItem("pixelplace-world-v2");if(saved)map.restore(JSON.parse(saved))}catch(e){console.warn("Не удалось прочитать сохранение",e)}refresh();
const dialog=$("help-dialog");$("help-button").onclick=()=>dialog.showModal();$("close-help").onclick=$("got-it").onclick=()=>dialog.close();
window.addEventListener("keydown",e=>{if(e.key==="Escape"&&dialog.open)dialog.close();});
