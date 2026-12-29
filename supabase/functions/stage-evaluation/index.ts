import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders={"Access-Control-Allow-Origin":"https://7ywhbdnpgm-dotcom.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"86400","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json","Cache-Control":"no-store"}});
const clean=(v:unknown,max=2000)=>String(v??"").trim().slice(0,max);
async function hashToken(token:string){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,"0")).join("");}
const url=Deno.env.get("SUPABASE_URL")!;
const pub=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}").default;
// Gebruik de legacy service-role JWT voor server-side databasebewerkingen.
 // De nieuwe sb_secret sleutel mag niet als Authorization Bearer-token worden gebruikt.
 const secret=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default;
 const serviceRole=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||secret;
 const admin=createClient(url,serviceRole,{auth:{persistSession:false,autoRefreshToken:false}});
const authClient=createClient(url,pub,{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const origin=req.headers.get("origin")||"";
 if(origin&&origin!=="https://7ywhbdnpgm-dotcom.github.io")return json({error:"Origin not allowed"},403);
 try{
  const body=await req.json(),action=clean(body.action,20);
  if(action==="list"){
   const auth=req.headers.get("authorization")||"",jwt=auth.startsWith("Bearer ")?auth.slice(7):"";
   if(!jwt)return json({error:"Login vereist"},401);
   const {data:authData,error:authError}=await authClient.auth.getUser(jwt);
   if(authError||!authData.user)return json({error:"Ongeldige sessie"},401);
   const userClient=createClient(url,pub,{global:{headers:{Authorization:`Bearer ${jwt}`}},auth:{persistSession:false,autoRefreshToken:false}});
   const {data:profile,error:profileError}=await userClient.from("profiles").select("id,role,active").eq("id",authData.user.id).maybeSingle();
   if(profileError||!profile||profile.role!=="head_scout"||!profile.active)return json({error:"Alleen de actieve hoofdscout kan evaluaties bekijken"},403);
   const ids=Array.isArray(body.trajectory_ids)?body.trajectory_ids.filter((x:unknown)=>typeof x==="string"&&/^[0-9a-f-]{36}$/i.test(x)).slice(0,200):[];
   if(!ids.length)return json({evaluations:[]});
   const {data,error}=await admin.from("stage_evaluation_requests").select("id,trajectory_id,status,submitted_at,submitted_by_name,evaluation,created_at").in("trajectory_id",ids).in("status",["pending","submitted"]).order("created_at",{ascending:false});
   if(error)return json({error:"Ingevulde evaluaties konden niet worden opgehaald"},500);
   return json({evaluations:data||[]});
  }
  if(action==="create"){
   const auth=req.headers.get("authorization")||"",jwt=auth.startsWith("Bearer ")?auth.slice(7):"";
   if(!jwt)return json({error:"Login vereist"},401);
   const {data:authData,error:authError}=await authClient.auth.getUser(jwt);
   if(authError||!authData.user)return json({error:"Ongeldige sessie"},401);
   const userClient=createClient(url,pub,{global:{headers:{Authorization:`Bearer ${jwt}`}},auth:{persistSession:false,autoRefreshToken:false}});
   const {data:profile, error:profileError}=await userClient.from("profiles").select("id,role,active").eq("id",authData.user.id).maybeSingle();
   if(profileError)return json({error:"Je Parkyscout-profiel kon niet worden gecontroleerd: "+profileError.message},403);
   if(!profile||profile.role!=="head_scout"||!profile.active)return json({error:"Alleen de actieve hoofdscout kan een evaluatieverzoek versturen"},403);
   const trajectoryId=clean(body.trajectory_id,64),phone=clean(body.trainer_phone,40)||null;
   if(!/^[0-9a-f-]{36}$/i.test(trajectoryId))return json({error:"Ongeldig traject"},400);
   const {data:t,error:te}=await admin.from("talent_development_trajectories").select("id,player_id,season,trajectory_type,closed_at").eq("id",trajectoryId).maybeSingle();
   if(te||!t)return json({error:"Traject niet gevonden"},404);
   if(!["Stage hoger team","BVO-traject","Eigen team"].includes(t.trajectory_type))return json({error:"Alleen toegewezen stages kunnen worden geëvalueerd"},400);
   if(t.closed_at)return json({error:"Dit traject is al afgesloten"},409);
   await admin.from("stage_evaluation_requests").update({status:"revoked",updated_at:new Date().toISOString()}).eq("trajectory_id",t.id).eq("status","pending");
   const token=[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,"0")).join("");
   const expires=new Date(Date.now()+14*86400000).toISOString();
   const {data:row,error}=await admin.from("stage_evaluation_requests").insert({trajectory_id:t.id,player_id:t.player_id,season:t.season,token_hash:await hashToken(token),trainer_phone:phone,trainer_name:clean(body.trainer_name,120)||null,status:"pending",expires_at:expires,requested_by:authData.user.id}).select("id,expires_at").single();
   if(error)return json({error:"Evaluatieverzoek kon niet worden aangemaakt"},500);
   return json({id:row.id,token,expires_at:row.expires_at});
  }
  const token=clean(body.token,128);
  if(!/^[a-f0-9]{64}$/i.test(token))return json({error:"Ongeldige of ontbrekende link"},400);
  const {data:r,error:re}=await admin.from("stage_evaluation_requests").select("id,trajectory_id,player_id,season,status,expires_at,trainer_name,submitted_at").eq("token_hash",await hashToken(token)).maybeSingle();
  if(re||!r)return json({error:"Deze evaluatielink is ongeldig"},404);
  if(["revoked","expired"].includes(r.status))return json({error:"Deze evaluatielink is niet meer actief"},410);
  if(body.action==="load"){
   if(r.status==="submitted")return json({submitted:true,submitted_at:r.submitted_at});
   if(Date.parse(r.expires_at)<=Date.now()){await admin.from("stage_evaluation_requests").update({status:"expired",updated_at:new Date().toISOString()}).eq("id",r.id);return json({error:"Deze evaluatielink is verlopen. Vraag de hoofdscout om een nieuwe link."},410);}
   const [{data:t},{data:p}]=await Promise.all([
    admin.from("talent_development_trajectories").select("trajectory_type,start_date,duration_weeks,bvo_name,target_team_id").eq("id",r.trajectory_id).single(),
    admin.from("players").select("full_name").eq("id",r.player_id).single()
   ]);
   let destination=t?.bvo_name||"";
   if(t?.target_team_id){const {data:team}=await admin.from("teams").select("name").eq("id",t.target_team_id).maybeSingle();destination=team?.name||destination;}
   return json({submitted:false,player_name:p?.full_name||"Speler",trajectory_type:t?.trajectory_type,destination,start_date:t?.start_date,duration_weeks:t?.duration_weeks,trainer_name:r.trainer_name,season:r.season});
  }
  if(body.action==="submit"){
   if(r.status!=="pending")return json({error:"Deze evaluatie is al verzonden"},409);
   if(Date.parse(r.expires_at)<=Date.now()){await admin.from("stage_evaluation_requests").update({status:"expired",updated_at:new Date().toISOString()}).eq("id",r.id);return json({error:"Deze evaluatielink is verlopen"},410);}
   const scores=body.scores||{},keys=["technical","tactical","speed","physical","mentality"];
   for(const k of keys)if(![1,2,3,4].includes(Number(scores[k])))return json({error:"Vul alle vijf beoordelingen in"},400);
   const evaluation={scores:Object.fromEntries(keys.map(k=>[k,Number(scores[k])])),development:clean(body.development,3000),strengths:clean(body.strengths,2000),development_points:clean(body.development_points,2000),recommendation:clean(body.recommendation,120),trainer_name:clean(body.submitted_by_name,120)||r.trainer_name||"Trainer"};
   if(!evaluation.development||!evaluation.recommendation)return json({error:"Vul de terugkoppeling en het eindadvies in"},400);
   const at=new Date().toISOString();
   const {data:updated,error:ue}=await admin.from("stage_evaluation_requests").update({status:"submitted",submitted_at:at,submitted_by_name:evaluation.trainer_name,evaluation,updated_at:at}).eq("id",r.id).eq("status","pending").select("id");
   if(ue||!updated?.length)return json({error:"Evaluatie kon niet worden opgeslagen. Mogelijk is deze al verzonden."},409);
   const [{data:p},{data:heads}]=await Promise.all([
    admin.from("players").select("full_name").eq("id",r.player_id).single(),
    admin.from("profiles").select("id").eq("role","head_scout").eq("active",true)
   ]);
   const summary=["Trainer: "+evaluation.trainer_name,"Eindadvies: "+evaluation.recommendation,"Ontwikkeling: "+evaluation.development,"Sterke punten: "+evaluation.strengths,"Ontwikkelpunten: "+evaluation.development_points].join("\n");
   await admin.from("talent_development_trajectories").update({evaluation:summary,updated_at:at}).eq("id",r.trajectory_id).is("closed_at",null);
   const notifications=(heads||[]).map(h=>({user_id:h.id,notification_type:"stage_evaluation_received",title:"Stage-evaluatie ontvangen",message:"De trainer heeft de stage-evaluatie van "+(p?.full_name||"een speler")+" ingestuurd.",related_player_id:r.player_id,related_trajectory_id:r.trajectory_id}));
   if(notifications.length)await admin.from("app_notifications").insert(notifications);
   await admin.from("stage_evaluation_requests").update({head_scout_notified_at:at}).eq("id",r.id);
   return json({success:true,message:"Bedankt! Je evaluatie is verzonden naar SV Parkhout."});
  }
  return json({error:"Onbekende actie"},400);
 }catch(e){console.error("stage-evaluation error:",e);return json({error:"Er ging iets mis. Probeer het later opnieuw."},500);}
});