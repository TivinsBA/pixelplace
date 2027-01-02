import { supabase } from "./supabase.js?v=20270102v129";
const $=id=>document.getElementById(id);
let mode="login",currentUser=null;
const emailFor=name=>name.toLowerCase()+"@users.pixelplace.invalid";
function message(t,error=false){
 const node=$("auth-message");
 if(!node){console.error("Pixelization: отсутствует #auth-message",t);return;}
 node.textContent=t;node.style.color=error?"#ff929b":"#9bb0b5";
}
function setMode(m){mode=m;$("tab-register").classList.toggle("selected",m==="register");$("tab-login").classList.toggle("selected",m==="login");$("auth-submit").innerHTML=m==="register"?'Создать аккаунт <span>→</span>':'Войти <span>→</span>';$("auth-password").autocomplete=m==="register"?"new-password":"current-password";$("auth-email-label").hidden=m!=="register";$("auth-title").textContent=m==="register"?"Создай свой аккаунт":"Добро пожаловать";$("auth-intro").textContent=m==="register"?"Один аккаунт — и ты можешь оставить свой след на общей карте.":"Войди в свой аккаунт, чтобы рисовать на общей карте мира.";message(m==="register"?"Почта необязательна. Логин должен быть уникальным.":"Введи свой логин и пароль.");}
function showAuth(){
 const screen=$("auth-screen"),profile=$("profile-modal");
 if(screen)screen.hidden=false;
 if(profile)profile.hidden=true;
}
function showApp(user){
 currentUser=user;
 window.pixelplaceCurrentUser=user;
 const created=$("profile-created");if(created)created.textContent=user.created_at?new Intl.DateTimeFormat("ru-RU",{day:"2-digit",month:"long",year:"numeric"}).format(new Date(user.created_at)):"—";
 const username=(user.user_metadata?.username||user.email?.split("@")[0]||"").toLowerCase();
 const isOwner=user.app_metadata?.role === "owner" && username === "qeo";
 const adminButton=$("admin-button");if(adminButton)adminButton.hidden=!isOwner;
 const role=$("profile-role");if(role)role.hidden=!isOwner;
 const screen=$("auth-screen"),app=$("app");
 if(screen)screen.hidden=true;
 if(app)app.hidden=false;
 const name=user.user_metadata?.username||user.email?.split("@")[0]||"Игрок";
 for(const [id,value] of [["user-name",name],["avatar-letter",name.slice(0,1).toUpperCase()],["profile-avatar-letter",name.slice(0,1).toUpperCase()],["profile-username",name],["profile-login",name],["profile-email",user.user_metadata?.contact_email||"Не указана"]]){
  const node=$(id);if(node)node.textContent=value;else console.warn("Pixelization: отсутствует #"+id);
 }
}
$("tab-register").onclick=()=>setMode("register");$("tab-login").onclick=()=>setMode("login");
void requireSession();
$("auth-close").onclick=()=>{if(currentUser)$("auth-screen").hidden=true;else message("Для работы с общей картой сначала войди в аккаунт.",true);};
$("auth-form").addEventListener("submit",async e=>{e.preventDefault();const name=$("auth-username").value.trim();const password=$("auth-password").value;const contactEmail=$("auth-email").value.trim();if(!/^[a-zA-Z0-9_]{3,20}$/.test(name)){message("Логин: 3–20 символов, латиница, цифры или _.",true);return;}if(password.length<8){message("Пароль должен содержать минимум 8 символов.",true);return;}if(mode==="register"&&contactEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)){message("Проверь адрес почты.",true);return;}const btn=$("auth-submit");btn.disabled=true;message("Подключаемся…");let timer;try{const request=mode==="register"?supabase.auth.signUp({email:emailFor(name),password,options:{data:{username:name,contact_email:contactEmail||null}}}):supabase.auth.signInWithPassword({email:emailFor(name),password});const result=await Promise.race([request,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("Supabase не ответил за 15 секунд. Проверь интернет.")),15000);})]);if(result.error)throw result.error;if(mode==="register"&&!result.data.session){message("Аккаунт создан. Для входа отключи Confirm email в Supabase.",true);return;}if(result.data.session)showApp(result.data.session.user);else message("Не удалось получить сессию. Попробуй войти.",true);}catch(err){message(err.message||"Не удалось выполнить вход.",true);}finally{clearTimeout(timer);btn.disabled=false;}});
export async function requireSession(){
  let timer;
  try {
    const result = await Promise.race([
      supabase.auth.getSession(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Supabase не ответил за 10 секунд. Проверь интернет.")), 10000); })
    ]);
    clearTimeout(timer);
    const { data: { session }, error } = result;
    if (error) throw error;
    if (session) showApp(session.user); else showAuth();
  } catch (e) {
    clearTimeout(timer);
    showAuth();
    message("Не удалось проверить сессию: " + (e.message || "ошибка подключения"), true);
  }
}
$("profile-button").onclick=()=>{if(!currentUser)return showAuth();$("profile-modal").hidden=false;};
const adminModal=$("admin-modal");
$("admin-button")?.addEventListener("click",()=>{if(currentUser?.app_metadata?.role!=="owner" || (currentUser?.user_metadata?.username||currentUser?.email?.split("@")[0]||"").toLowerCase()!=="qeo")return;const count=$("pixel-count")?.textContent||"—";$("admin-pixel-count").textContent=count;adminModal.hidden=false;window.dispatchEvent(new CustomEvent("pixelplace:admin-open"));});
$("admin-close")?.addEventListener("click",()=>{adminModal.hidden=true;});
$("admin-backdrop")?.addEventListener("click",()=>{adminModal.hidden=true;});
$("profile-close").onclick=()=>{$("profile-modal").hidden=true;};
$("profile-backdrop").onclick=()=>{$("profile-modal").hidden=true;};
$("preview-close")?.addEventListener("click",()=>{$("preview-modal").hidden=true;});
$("preview-backdrop")?.addEventListener("click",()=>{$("preview-modal").hidden=true;});
window.addEventListener("pixelplace:inspect-player",async event=>{
 const {userId,username}=event.detail||{};
 if(!userId)return;
 const modal=$("preview-modal");
 $("preview-name").textContent=username||"Игрок";
 $("preview-level").textContent="Загрузка…";
 $("preview-total").textContent="Загрузка…";
 $("preview-created").textContent="Загрузка…";
 $("preview-clan-link").hidden=true;
 modal.hidden=false;
 try{
  const [profileResult,progressResult]=await Promise.all([
   supabase.from("profiles").select("username,display_name,created_at").eq("id",userId).maybeSingle(),
   supabase.from("player_progress").select("level,total_placed").eq("user_id",userId).maybeSingle()
  ]);
  if(profileResult.error)throw profileResult.error;
  if(progressResult.error)throw progressResult.error;
  const profile=profileResult.data||{},progress=progressResult.data||{};
  $("preview-name").textContent=profile.display_name||profile.username||username||"Игрок";
  $("preview-level").textContent=String(progress.level??1);
  $("preview-total").textContent=Number(progress.total_placed||0).toLocaleString("ru-RU");
  $("preview-created").textContent=profile.created_at?new Intl.DateTimeFormat("ru-RU",{day:"2-digit",month:"long",year:"numeric"}).format(new Date(profile.created_at)):"—";
 }catch(error){
  console.warn("Player profile lookup failed:",error);
  $("preview-level").textContent="—";
  $("preview-total").textContent="—";
  $("preview-created").textContent="Профиль недоступен";
 }
});
$("sign-out").onclick=async()=>{const {error}=await supabase.auth.signOut();if(error){alert(error.message);return;}currentUser=null;$("profile-modal").hidden=true;showAuth();setMode("login");};
window.addEventListener("keydown",e=>{if(e.key==="Escape"){$("admin-modal").hidden=true;$("profile-modal").hidden=true;if(currentUser)$("auth-screen").hidden=true;}});
supabase.auth.onAuthStateChange((_event,session)=>{if(session){showApp(session.user);}else if(currentUser){currentUser=null;window.pixelplaceCurrentUser=null;showAuth();}window.dispatchEvent(new CustomEvent("pixelplace:session",{detail:session||null}));});
setMode("login");
