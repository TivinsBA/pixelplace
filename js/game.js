import { supabase } from "./supabase.js?v=20270102v133";

const $ = id => document.getElementById(id);
const fmt = value => Number(value || 0).toLocaleString("ru-RU");
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateText = value => value ? new Intl.DateTimeFormat("ru-RU",{day:"2-digit",month:"long",year:"numeric"}).format(new Date(value)) : "—";

export class GameSystem {
  constructor(map) {
    this.map=map; this.user=null; this.state=null; this.clans=[]; this.myClanId=null; this.leaderboards=null; this.timer=null;
    this.owner=false; this.bind();
    this.timer=setInterval(()=>this.renderState(),1000);
  }
  async rpc(name,args={}) {
    const {data,error}=await supabase.rpc(name,args);
    if(error) throw error;
    return data;
  }
  async setUser(user) {
    this.user=user;
    this.owner=user?.app_metadata?.role==="owner" && (user?.user_metadata?.username||user?.email?.split("@")[0]||"").toLowerCase()==="qeo";
    this.applyOwnerBrush();
    if(!user) { this.state=null; this.renderState(); return; }
    try { this.setState(await this.rpc("get_game_state")); }
    catch(error) { console.warn("Pixelization game state:",error); }
    await this.refreshClans().catch(error=>console.warn("Clan state:",error));
  }
  setState(state) { if(state){this.state=state;this.renderState();} }
  getAvailablePixels() {
    if(!this.state) return 0;
    const s=this.state;
    if(Number(s.current_pixels)>=Number(s.max_pixels)) return Number(s.current_pixels);
    const elapsed=Math.max(0,Math.floor((Date.now()-new Date(s.last_regen_at).getTime())/1000));
    return Math.min(Number(s.max_pixels),Number(s.current_pixels)+Math.floor(elapsed/Number(s.regen_seconds||10)));
  }
  renderState() {
    const s=this.state;
    if(!s) {
      const available=$("available-count");if(available)available.textContent="0";
      for(const id of ["game-pixels","game-coins","game-level","game-xp","game-xp-label","game-timer"]) {const n=$(id);if(n)n.textContent="—";}
      return;
    }
    const current=this.getAvailablePixels();
    const removed=this.map?.setPendingLimit(current)||0;
    if(removed)this.map.onChange();
    const put=(id,value)=>{const n=$(id);if(n)n.textContent=value;};
    put("game-pixels",fmt(current)+" / "+fmt(s.max_pixels)); put("available-count",fmt(current)); put("economy-pixels",fmt(current)+" / "+fmt(s.max_pixels));
    put("game-coins",fmt(s.coins)); put("economy-coins",fmt(s.coins));
    put("game-level",String(s.level)); put("economy-level",String(s.level));
    put("game-xp",fmt(s.xp)+" / "+fmt(s.next_xp)); put("economy-xp",fmt(s.xp)+" / "+fmt(s.next_xp));
    put("game-xp-label","Уровень "+s.level); put("economy-xp-label","Уровень "+s.level);
    const bar=$("game-xp-bar"); if(bar) bar.style.width=Math.min(100,100*Number(s.xp)/Math.max(1,Number(s.next_xp)))+"%"; const ebar=$("economy-xp-bar"); if(ebar) ebar.style.width=Math.min(100,100*Number(s.xp)/Math.max(1,Number(s.next_xp)))+"%";
    let remaining=0;
    if(current<Number(s.max_pixels)) {
      const elapsed=Math.max(0,Math.floor((Date.now()-new Date(s.last_regen_at).getTime())/1000));
      remaining=Number(s.regen_seconds||10)-(elapsed%Number(s.regen_seconds||10));
      if(remaining===Number(s.regen_seconds||10)) remaining=Number(s.regen_seconds||10);
    }
    put("game-timer",current>=Number(s.max_pixels)?"Лимит заполнен":"+"+remaining+" сек. до пикселя");
    put("game-total-placed",fmt(s.total_placed));
    put("regen-level",String(s.regen_level||0));
    put("capacity-level",String(s.capacity_level||0));
    put("regen-speed",Number(s.regen_seconds||10)+" сек.");
    put("capacity-value",fmt(s.max_pixels));
    const regenButton=$("upgrade-regen");
    if(regenButton){regenButton.disabled=Number(s.regen_level)>=5;regenButton.textContent=Number(s.regen_level)>=5?"Максимум":"Улучшить · "+fmt(800*(Number(s.regen_level||0)+1))+" ◈";}
    const capacityButton=$("upgrade-capacity");
    if(capacityButton){capacityButton.disabled=Number(s.coins)<500;capacityButton.textContent="Улучшить · 500 ◈";}

  }
  applyOwnerBrush() {
    const controls=$("owner-brush-control");
    if(controls) controls.hidden=!this.owner;
    if(this.map) this.map.setBrush(this.owner?Number($("owner-brush-size")?.value||1):1);
  }
  bind() {
    document.querySelectorAll("[data-open-community]").forEach(b=>b.addEventListener("click",()=>this.open(b.dataset.openCommunity)));
    $("community-close")?.addEventListener("click",()=>{$("community-modal").hidden=true;});
    $("community-backdrop")?.addEventListener("click",()=>{$("community-modal").hidden=true;});
    document.querySelectorAll("[data-community-tab]").forEach(b=>b.addEventListener("click",()=>this.open(b.dataset.communityTab)));
    $("shop-buy-10")?.addEventListener("click",()=>this.buyPack(10));
    $("shop-buy-50")?.addEventListener("click",()=>this.buyPack(50));
    $("upgrade-regen")?.addEventListener("click",()=>this.buyUpgrade("regen"));
    $("upgrade-capacity")?.addEventListener("click",()=>this.buyUpgrade("capacity"));
    $("leaderboard-players")?.addEventListener("click",()=>this.loadLeaderboard("players"));
    $("leaderboard-clans")?.addEventListener("click",()=>this.loadLeaderboard("clans"));
    $("clan-create-form")?.addEventListener("submit",e=>{e.preventDefault();this.createClan();});
    $("clan-join-form")?.addEventListener("submit",e=>{e.preventDefault();this.joinClan();});
    $("owner-brush-size")?.addEventListener("input",e=>{const out=$("owner-brush-value");if(out)out.textContent=e.target.value+" px";if(this.owner)this.map.setBrush(Number(e.target.value));});
    $("admin-button")?.addEventListener("click",()=>setTimeout(()=>this.loadAdminUsers(),0));
    window.addEventListener("pixelplace:admin-open",()=>this.loadAdminUsers());
    window.addEventListener("pixelplace:open-clan",()=>this.open("clans"));
    document.addEventListener("click",e=>{
      const target=e.target.closest("[data-player-id],[data-clan-id],[data-clan-action]");
      if(!target)return;
      if(target.dataset.playerId)this.openPlayer(target.dataset.playerId);
      else if(target.dataset.clanId){const clanId=target.dataset.clanId;if(target.id==="profile-clan-link")$("profile-modal").hidden=true;this.open("clans");this.openClan(clanId);}
      else if(target.dataset.clanAction==="leave")this.leaveClan();
      else if(target.dataset.clanAction==="regen-code")this.regenerateCode();
      else if(target.dataset.clanAction==="kick")this.kickMember(target.dataset.userId);
    });
    $("preview-close")?.addEventListener("click",()=>{$("preview-modal").hidden=true;});
    $("preview-backdrop")?.addEventListener("click",()=>{$("preview-modal").hidden=true;});
    $("preview-clan-link")?.addEventListener("click",()=>{const id=$("preview-clan-link").dataset.clanId;if(id){$("preview-modal").hidden=true;this.open("clans");this.openClan(id);}});
  }
  open(tab="economy") {
    const modal=$("community-modal"); if(!modal)return;
    modal.hidden=false; this.setTab(tab);
    if(tab==="economy") this.refreshState();
    if(tab==="leaderboard") this.loadLeaderboard("players");
    if(tab==="clans") this.refreshClans();
  }
  setTab(tab) {
    document.querySelectorAll("[data-community-tab]").forEach(b=>b.classList.toggle("selected",b.dataset.communityTab===tab));
    document.querySelectorAll("[data-community-pane]").forEach(p=>p.hidden=p.dataset.communityPane!==tab);
  }
  async refreshState() { try{this.setState(await this.rpc("get_game_state"));}catch(e){this.toast(e.message,true);} }
  toast(message,error=false) {
    let n=$("app-toast");
    if(!n){n=document.createElement("div");n.id="app-toast";n.className="app-toast";document.body.append(n);}
    n.textContent=message;n.dataset.type=error?"error":"success";n.classList.add("visible");
    clearTimeout(this.toastTimer);this.toastTimer=setTimeout(()=>n.classList.remove("visible"),3200);
  }
  async buyPack(amount) {
    const b=$("shop-buy-"+amount);if(b)b.disabled=true;
    try{this.setState(await this.rpc("buy_pixel_pack",{p_pack:amount}));this.toast("Куплено: +"+amount+" пикселей.");}
    catch(e){this.toast(e.message,true);}
    finally{if(b)b.disabled=false;}
  }
  async buyUpgrade(name) {
    const b=$("upgrade-"+name);if(b)b.disabled=true;
    try{this.setState(await this.rpc("buy_upgrade",{p_upgrade:name}));this.toast("Улучшение приобретено.");}
    catch(e){this.toast(e.message,true);}
    finally{if(b)b.disabled=false;}
  }
  async loadLeaderboard(type="players") {
    const list=$("leaderboard-list"); if(!list)return;
    $("leaderboard-players")?.classList.toggle("selected",type==="players");
    $("leaderboard-clans")?.classList.toggle("selected",type==="clans");
    list.innerHTML='<p class="community-muted">Загружаем таблицу…</p>';
    try{
      this.leaderboards=await this.rpc("get_leaderboards");
      const rows=this.leaderboards?.[type]||[];
      if(!rows.length){list.innerHTML='<p class="community-muted">Пока нет результатов. Будь первым!</p>';return;}
      list.innerHTML=rows.map((r,i)=>type==="players"
        ?'<button class="leader-row" data-player-id="'+escapeHtml(r.id)+'"><span class="leader-place">'+(r.place||i+1)+'</span><span class="leader-name"><b>'+escapeHtml(r.username)+'</b><small>Уровень '+fmt(r.level)+'</small></span><strong>'+fmt(r.total_placed)+' px</strong></button>'
        :'<button class="leader-row" data-clan-id="'+escapeHtml(r.id)+'"><span class="leader-place">'+(r.place||i+1)+'</span><span class="leader-name"><b>'+escapeHtml(r.name)+'</b><small>'+fmt(r.member_count)+' участников</small></span><strong>'+fmt(r.total_pixels)+' px</strong></button>'
      ).join("");
    }catch(e){list.innerHTML='<p class="community-error">'+escapeHtml(e.message)+'</p>';}
  }
  async refreshClans() {
    const data=await this.rpc("get_clans");
    this.clans=data?.clans||[];this.myClanId=data?.my_clan_id||null;
    const mine=this.clans.find(c=>c.id===this.myClanId);
    const row=$("profile-clan-row");
    if(row) {
      row.hidden=!mine;
      const link=$("profile-clan-link");
      if(link){link.textContent=mine?mine.name:"—";link.dataset.clanId=mine?.id||"";}
    }
    const createSection=$("clan-create-section");
    if(createSection) createSection.hidden=Boolean(mine);
    this.renderClans(mine);
  }
  renderClans(mine) {
    const current=$("my-clan-card"), list=$("clan-list");
    if(current) {
      if(!mine) current.innerHTML='<p class="community-muted">Ты пока не состоишь в клане.</p>';
      else current.innerHTML='<div class="clan-current-head"><b>'+escapeHtml(mine.name)+'</b><span>'+fmt(mine.total_pixels)+' px всего</span></div><p class="community-muted">'+fmt(mine.member_count)+' участников · '+(mine.my_role==="leader"?"Владелец":"Участник")+'</p>'
        +(mine.my_role==="leader"&&mine.invite_code?'<div class="clan-code"><span>КОД ВСТУПЛЕНИЯ</span><b>'+escapeHtml(mine.invite_code)+'</b><button data-clan-action="regen-code">Обновить код</button></div>':'')
        +'<button class="action-secondary" data-clan-action="leave">Покинуть клан</button>';
      if(mine?.my_role==="leader") {
        current.innerHTML+='<div class="clan-members">'+(mine.members||[]).filter(m=>m.member_role!=="leader").map(m=>'<div class="clan-member"><span>'+escapeHtml(m.username)+'</span><button data-clan-action="kick" data-user-id="'+escapeHtml(m.user_id)+'">Исключить</button></div>').join("")+'</div>';
      }
    }
    if(list) list.innerHTML=this.clans.length?this.clans.map(c=>'<button class="clan-list-row" data-clan-id="'+escapeHtml(c.id)+'"><span><b>'+escapeHtml(c.name)+'</b><small>'+fmt(c.member_count)+' участников</small></span><strong>'+fmt(c.total_pixels)+' px</strong></button>').join(""):'<p class="community-muted">Кланов пока нет. Создай первый!</p>';
  }
  async createClan() {
    const name=$("clan-name")?.value.trim(), description=$("clan-description")?.value.trim()||"";
    try{await this.rpc("create_clan",{p_name:name,p_description:description});$("clan-create-form").reset();await this.refreshClans();this.toast("Клан создан! Ты его владелец.");}
    catch(e){this.toast(e.message,true);}
  }
  async joinClan() {
    const code=$("clan-code-input")?.value.trim();
    try{await this.rpc("join_clan",{p_code:code});$("clan-join-form").reset();await this.refreshClans();this.toast("Ты вступил в клан.");}
    catch(e){this.toast(e.message,true);}
  }
  async leaveClan() {
    if(!confirm("Покинуть текущий клан?"))return;
    try{await this.rpc("leave_clan");await this.refreshClans();this.toast("Ты покинул клан.");}
    catch(e){this.toast(e.message,true);}
  }
  async regenerateCode() {
    try{const r=await this.rpc("regenerate_clan_code");await this.refreshClans();this.toast("Новый код: "+r.invite_code);}
    catch(e){this.toast(e.message,true);}
  }
  async kickMember(userId) {
    if(!confirm("Исключить участника из клана?"))return;
    try{await this.rpc("kick_clan_member",{p_user_id:userId});await this.refreshClans();this.toast("Участник исключён.");}
    catch(e){this.toast(e.message,true);}
  }
  async openClan(id) {
    const clan=this.clans.find(c=>c.id===id); if(!clan)return;
    const box=$("clan-detail"); if(!box)return;
    $("clan-list-view").hidden=true;box.hidden=false;
    box.innerHTML='<button class="action-secondary" id="clan-detail-back">← К списку кланов</button><h3>'+escapeHtml(clan.name)+'</h3><p class="community-muted">'+escapeHtml(clan.description||"Без описания")+'</p><div class="community-stats"><span>Участники <b>'+fmt(clan.member_count)+'</b></span><span>Пиксели <b>'+fmt(clan.total_pixels)+'</b></span></div><div class="clan-members">'+(clan.members||[]).map(m=>'<div class="clan-member"><span>'+escapeHtml(m.username)+'</span><small>'+(m.member_role==="leader"?"Владелец":"Участник")+'</small></div>').join("")+'</div>';
    $("clan-detail-back").onclick=()=>{box.hidden=true;$("clan-list-view").hidden=false;};
  }
  async openPlayer(id) {
    try{
      const p=await this.rpc("get_player_profile",{p_user_id:id});if(!p)return;
      $("preview-name").textContent=p.username||"Игрок";
      $("preview-level").textContent="Уровень "+fmt(p.level);
      $("preview-total").textContent=fmt(p.total_placed)+" пикселей закрашено";
      $("preview-created").textContent="В Pixelization с "+dateText(p.created_at);
      const link=$("preview-clan-link");
      if(p.clan?.id){link.hidden=false;link.textContent="Клан: "+p.clan.name;link.dataset.clanId=p.clan.id;}
      else {link.hidden=true;link.dataset.clanId="";}
      $("preview-modal").hidden=false;
    }catch(e){this.toast(e.message,true);}
  }
  async loadAdminUsers() {
    if(!this.owner)return;
    const list=$("admin-user-list");if(!list)return;
    list.innerHTML='<p class="community-muted">Загружаем пользователей…</p>';
    try{
      const users=await this.rpc("get_admin_users");
      list.innerHTML=users.length?users.map(u=>'<button class="admin-user-row" data-player-id="'+escapeHtml(u.id)+'"><span><b>'+escapeHtml(u.username)+'</b><small>'+dateText(u.created_at)+'</small></span><strong>Ур. '+fmt(u.level)+' · '+fmt(u.total_placed)+' px</strong></button>').join(""):'<p class="community-muted">Пользователей пока нет.</p>';
    }catch(e){list.innerHTML='<p class="community-error">'+escapeHtml(e.message)+'</p>';}
  }
}
