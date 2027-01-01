import { supabase } from "./supabase.js";
export class SharedPixels{
constructor(map,user){this.map=map;this.user=user;this.channel=null;this.queue=new Map();this.timer=null;this.username=user.user_metadata?.username||"Player";}
async start(){const {data,error}=await supabase.from("pixel_tiles").select("x,y,color").limit(100000);if(error)throw error;for(const p of data||[])this.map.setRemotePixel(p.x,p.y,p.color);this.map.render();this.channel=supabase.channel("world-pixels").on("postgres_changes",{event:"*",schema:"public",table:"pixel_tiles"},payload=>{const p=payload.new||payload.old;if(!p)return;if(payload.eventType==="DELETE")this.map.deleteRemotePixel(p.x,p.y);else this.map.setRemotePixel(p.x,p.y,p.color);this.map.render();}).subscribe();this.map.onPixel=(p)=>this.enqueue(p);return()=>{if(this.channel)supabase.removeChannel(this.channel);clearTimeout(this.timer);};}
enqueue(p){this.queue.set(p.x+","+p.y,p);clearTimeout(this.timer);this.timer=setTimeout(()=>this.flush(),180);}
async flush(){const items=[...this.queue.values()];this.queue.clear();if(!items.length)return;const rows=items.map(p=>({x:p.x,y:p.y,color:p.color,user_id:this.user.id,username:this.username}));const {error}=await supabase.from("pixel_tiles").upsert(rows,{onConflict:"x,y"});if(error){console.error(error);this.map.showMessage?.("Не удалось отправить пиксели: "+error.message);}}
async clearMine(){const {error}=await supabase.from("pixel_tiles").delete().eq("user_id",this.user.id);if(error)throw error;}
}
