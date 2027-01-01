import { supabase } from "./supabase.js";
const $=id=>document.getElementById(id);
let mode="register";
const emailFor=name=>name.toLowerCase()+"@users.pixelplace.invalid";
function message(t,error=false){$("auth-message").textContent=t;$("auth-message").style.color=error?"#ff8e8e":"#94aaa9";}
function setMode(m){mode=m;$("tab-register").classList.toggle("selected",m==="register");$("tab-login").classList.toggle("selected",m==="login");$("auth-submit").textContent=m==="register"?"Создать аккаунт":"Войти";$("auth-password").autocomplete=m==="register"?"new-password":"current-password";$("auth-email").hidden=m!=="register";message(m==="register"?"Почта необязательна. Придумай уникальный логин.":"Введи свой логин и пароль.");}
$("tab-register").onclick=()=>setMode("register");$("tab-login").onclick=()=>setMode("login");
$("auth-form").addEventListener("submit",async e=>{e.preventDefault();const name=$("auth-username").value.trim();const password=$("auth-password").value;const contactEmail=$("auth-email").value.trim();if(!/^[a-zA-Z0-9_]{3,20}$/.test(name)){message("Логин: 3–20 символов, латиница, цифры или _.",true);return;}if(password.length<8){message("Пароль должен содержать минимум 8 символов.",true);return;}const btn=$("auth-submit");btn.disabled=true;message("Подключаемся…");try{const email=emailFor(name);if(mode==="register"){const {data,error}=await supabase.auth.signUp({email,password,options:{data:{username:name,contact_email:contactEmail||null}}});if(error)throw error;if(!data.session){message("Аккаунт создан. Если вход не выполнен, отключи Confirm email в Supabase Auth settings.");return;}}else{const {error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error;}}catch(err){message(err.message||"Не удалось выполнить вход.",true);}finally{btn.disabled=false;}});
export async function requireSession(){const {data:{session}}=await supabase.auth.getSession();if(session){showApp(session.user);return;}$("auth-screen").hidden=false;$("app").hidden=true;}
export function showApp(user){$("auth-screen").hidden=true;$("app").hidden=false;$("user-name").textContent=user.user_metadata?.username||"Игрок";}
$("sign-out").onclick=async()=>{await supabase.auth.signOut();location.reload();};
supabase.auth.onAuthStateChange((_event,session)=>{if(session)showApp(session.user);else{$("auth-screen").hidden=false;$("app").hidden=true;}});
