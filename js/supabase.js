import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
export const supabase=createClient("https://eaynsnqhcvugrfjnfeqz.supabase.co","sb_publishable_p7TVyxh6_q9jm0n_cSlMgg_LHLAgx3y",{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
