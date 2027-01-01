import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(s:number,b:unknown)=>new Response(JSON.stringify(b),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const te=new TextEncoder(),hex=(b:Uint8Array)=>[...b].map(x=>x.toString(16).padStart(2,"0")).join(""),unhex=(s:string)=>new Uint8Array((s.match(/.{2}/g)||[]).map(x=>parseInt(x,16)));
const hash=async(s:string)=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",te.encode(s))));
const rand=(n:number)=>crypto.getRandomValues(new Uint8Array(n));
const tokenString=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out(405,{error:"Method not allowed"});
 try{
  const url=Deno.env.get("SUPABASE_URL")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!;
  const admin=createClient(url,service,{auth:{persistSession:false}}),body=await req.json(),action=String(body.action||"");
  const keyResult=await admin.rpc("get_team_review_invitation_aes_key");
  const keyHex=keyResult.data;
  if(["create","list","recover","revoke"].includes(action)){
   const auth=req.headers.get("Authorization")||"",uc=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
   const {data:{user}}=await uc.auth.getUser();if(!user)return out(401,{error:"Authentication required"});
   const {data:p}=await admin.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
   if(!p?.active||p.role!=="head_scout")return out(403,{error:"Head scout access required"});
   if(keyResult.error||!keyHex)return out(500,{error:"Encryption key unavailable"});
   const key=await crypto.subtle.importKey("raw",unhex(keyHex),{name:"AES-GCM"},false,["encrypt","decrypt"]);
   if(action==="create"){
    const roundId=String(body.round_id||""),name=String(body.trainer_name||"Nog niet ingevuld").trim()||"Nog niet ingevuld",phone=String(body.trainer_phone||"").trim();
    if(!roundId)return out(400,{error:"Round required"});
    const {data:round}=await admin.from("team_player_review_rounds").select("id,trainer_id").eq("id",roundId).maybeSingle();if(!round)return out(404,{error:"Round not found"});
    await admin.from("team_player_review_invitations").update({status:"revoked",session_token_hash:null,session_expires_at:null}).eq("round_id",roundId).eq("status","pending");
    const id=crypto.randomUUID(),token=tokenString(rand(32)),code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0");
    const iv=rand(12),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,te.encode(code));
    const {data:inv,error}=await admin.from("team_player_review_invitations").insert({id,round_id:roundId,token_hash:await hash("invite:"+token),status:"pending",expires_at:new Date(Date.now()+7*86400000).toISOString(),created_by:user.id,trainer_name:name,trainer_phone:phone||null,access_code_hash:await hash("code:"+id+":"+code),access_code_ciphertext:hex(new Uint8Array(cipher)),access_code_nonce:hex(iv),access_code_key_version:1,failed_attempts:0}).select("id,round_id,status,expires_at,trainer_name,trainer_phone,created_at").single();
    if(error)return out(400,{error:error.message});await admin.from("team_player_review_rounds").update({status:"sent"}).eq("id",roundId);return out(200,{invitation:inv,token,access_code:code});
   }
   if(action==="revoke"){const invitationId=String(body.invitation_id||"");if(!invitationId)return out(400,{error:"Invitation id required"});const {error}=await admin.from("team_player_review_invitations").update({status:"revoked",session_token_hash:null,session_expires_at:null}).eq("id",invitationId).eq("status","pending");if(error)return out(400,{error:error.message});return out(200,{revoked:true});}
   let q=admin.from("team_player_review_invitations").select("id,round_id,status,expires_at,trainer_name,trainer_phone,failed_attempts,locked_until,created_at,access_code_ciphertext,access_code_nonce");
   if(body.round_id)q=q.eq("round_id",String(body.round_id));if(body.invitation_id)q=q.eq("id",String(body.invitation_id));
   const {data:rows,error}=await q.order("created_at",{ascending:false});if(error)return out(400,{error:error.message});
   const items=[];for(const row of rows||[]){const item={...row};if(action==="recover"||body.include_codes===true){const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(row.access_code_nonce)},key,unhex(row.access_code_ciphertext));item.access_code=new TextDecoder().decode(plain);}delete item.access_code_ciphertext;delete item.access_code_nonce;items.push(item);}
   return out(200,{invitations:items});
  }
  if(action==="verify"){
   if(keyResult.error||!keyHex)return out(500,{error:"Encryption key unavailable"});
   const id=String(body.invitation_id||""),token=String(body.token||""),code=String(body.access_code||"");
   if(!id||!token||!/^\d{6}$/.test(code))return out(400,{error:"Invalid invitation credentials"});
   const session=tokenString(rand(32)),expiry=new Date(Date.now()+12*3600000).toISOString();
   const {data:verification,error:verificationError}=await admin.rpc("verify_team_review_invitation_atomic",{p_invitation_id:id,p_token_hash:await hash("invite:"+token),p_code_hash:await hash("code:"+id+":"+code),p_session_hash:await hash("session:"+session),p_session_expires_at:expiry});
   if(verificationError)return out(500,{error:"Invitation verification unavailable"});
   const row=Array.isArray(verification)?verification[0]:verification;
   if(row?.result==="locked")return out(429,{error:"Temporarily locked"});
   if(row?.result==="inactive")return out(410,{error:"Invitation expired or inactive"});
   if(row?.result!=="verified")return out(401,{error:"Link or access code incorrect"});
   return out(200,{verified:true,access_session:session,session_expires_at:expiry,trainer_name:row.trainer_name});
  }
  if(["start_player_check","verify_player_check","form_data","get_drafts","save_drafts","submit"].includes(action)){
   const id=String(body.invitation_id||""),session=String(body.access_session||"");if(!id||!session)return out(401,{error:"Verified trainer session required"});
   const {data:inv}=await admin.from("team_player_review_invitations").select("id,round_id,status,expires_at,session_token_hash,session_expires_at,trainer_name,player_check_started_at,player_check_attempts,player_check_locked_until,player_check_verified_at").eq("id",id).maybeSingle();
   if(!inv||inv.status!=="pending"||new Date(inv.expires_at).getTime()<Date.now()||!inv.session_token_hash||new Date(inv.session_expires_at||0).getTime()<Date.now()||await hash("session:"+session)!==inv.session_token_hash)return out(401,{error:"Trainer session expired. Verify the invitation again."});
   const {data:round}=await admin.from("team_player_review_rounds").select("id,season,period,team_id,team_type,trainer_id,teams(name)").eq("id",inv.round_id).maybeSingle();
   if(!round)return out(400,{error:"Review round not found."});
   if(inv.player_check_locked_until&&new Date(inv.player_check_locked_until).getTime()>Date.now())return out(429,{error:"De teamcontrole is tijdelijk geblokkeerd. Vraag de hoofdscout om hulp."});
   if(action==="start_player_check"){
    if(inv.player_check_verified_at)return out(200,{started:true,verified:true,team_name:round.teams?.name});
    const now=Date.now(),started=inv.player_check_started_at?new Date(inv.player_check_started_at).getTime():0;
    if(started&&now-started<=120000)return out(200,{started:true,expires_at:new Date(started+120000).toISOString(),team_name:round.teams?.name});
    let attempts=Number(inv.player_check_attempts||0);
    if(started&&now-started>120000)attempts++;
    if(attempts>=3){await admin.from("team_player_review_invitations").update({player_check_attempts:3,player_check_locked_until:new Date(now+15*60000).toISOString()}).eq("id",id);return out(429,{error:"De tijd is verstreken. De teamcontrole is 15 minuten geblokkeerd."});}
    const expires=new Date(now+120000).toISOString();
    await admin.from("team_player_review_invitations").update({player_check_started_at:new Date(now).toISOString(),player_check_attempts:attempts}).eq("id",id);
    return out(200,{started:true,expires_at:expires,attempts_remaining:3-attempts,team_name:round.teams?.name});
   }
   if(action==="verify_player_check"){
    if(inv.player_check_verified_at)return out(200,{verified:true});
    const started=inv.player_check_started_at?new Date(inv.player_check_started_at).getTime():0;
    if(!started||Date.now()-started>120000){
     const attempts=Number(inv.player_check_attempts||0)+1,locked=attempts>=3?new Date(Date.now()+15*60000).toISOString():null;
     await admin.from("team_player_review_invitations").update({player_check_attempts:Math.min(attempts,3),player_check_started_at:null,player_check_locked_until:locked}).eq("id",id);
     return out(attempts>=3?429:408,{error:attempts>=3?"Drie pogingen gebruikt. De teamcontrole is 15 minuten geblokkeerd.":"De twee minuten zijn verstreken. Start de teamcontrole opnieuw.",attempts_remaining:Math.max(0,3-attempts)});
    }
    const a=String(body.player_one||"").trim().toLocaleLowerCase("nl-NL").replace(/\\s+/g," "),b=String(body.player_two||"").trim().toLocaleLowerCase("nl-NL").replace(/\\s+/g," ");
    if(a.length<2||b.length<2||a===b)return out(400,{error:"Vul twee verschillende spelersnamen in."});
    const {data:players,error:playerError}=await admin.from("players").select("full_name").eq("active",true).is("archived_at",null).or("current_team_id.eq."+round.team_id+",team_id.eq."+round.team_id);
    if(playerError)return out(500,{error:"Spelers konden niet worden gecontroleerd."});
    const names=new Set((players||[]).map(p=>String(p.full_name||"").trim().toLocaleLowerCase("nl-NL").replace(/\\s+/g," ")));
    const passed=names.has(a)&&names.has(b);
    if(!passed){
     const attempts=Number(inv.player_check_attempts||0)+1,locked=attempts>=3?new Date(Date.now()+15*60000).toISOString():null;
     await admin.from("team_player_review_invitations").update({player_check_attempts:Math.min(attempts,3),player_check_started_at:null,player_check_locked_until:locked}).eq("id",id);
     return out(attempts>=3?429:401,{error:"De teamcontrole is niet gelukt. Controleer de namen en probeer opnieuw.",attempts_remaining:Math.max(0,3-attempts)});
    }
    await admin.from("team_player_review_invitations").update({player_check_verified_at:new Date().toISOString()}).eq("id",id);
    return out(200,{verified:true});
   }
   if(action==="form_data"&&!inv.player_check_verified_at)return out(403,{error:"Voltooi eerst de teamcontrole met twee spelersnamen."});

   const id=String(body.invitation_id||""),session=String(body.access_session||"");if(!id||!session)return out(401,{error:"Verified trainer session required"});
   const {data:inv}=await admin.from("team_player_review_invitations").select("id,round_id,status,expires_at,session_token_hash,session_expires_at,trainer_name").eq("id",id).maybeSingle();
   if(!inv||inv.status!=="pending"||new Date(inv.expires_at).getTime()<Date.now()||!inv.session_token_hash||new Date(inv.session_expires_at||0).getTime()<Date.now()||await hash("session:"+session)!==inv.session_token_hash)return out(401,{error:"Trainer session expired. Verify the invitation again."});
   const {data:round}=await admin.from("team_player_review_rounds").select("id,season,period,team_id,team_type,trainer_id,teams(name)").eq("id",inv.round_id).maybeSingle();
   if(!round)return out(400,{error:"Review round not found."});
   if(action==="form_data"){
    const {data:players,error}=await admin.from("players").select("id,full_name,position").eq("active",true).is("archived_at",null).or("current_team_id.eq."+round.team_id+",team_id.eq."+round.team_id).order("full_name");
    if(error)return out(400,{error:error.message});
    return out(200,{round:{season:round.season,period:round.period,team_name:round.teams?.name,team_type:round.team_type,trainer_name:inv.trainer_name},players:players||[]});
   }
   if(action==="get_drafts"){
    const {data:drafts,error}=await admin.from("team_player_review_drafts").select("player_id,payload,updated_at").eq("invitation_id",id);
    if(error)return out(400,{error:"Concepten konden niet worden geladen."});
    return out(200,{drafts:drafts||[]});
   }
   if(action==="save_drafts"){
    const drafts=Array.isArray(body.drafts)?body.drafts:[];
    if(drafts.length>60)return out(400,{error:"Te veel conceptregels."});
    const ids=drafts.map(x=>String(x.player_id||""));
    if(ids.some(x=>!x)||new Set(ids).size!==ids.length)return out(400,{error:"Ongeldige of dubbele speler."});
    if(ids.length){const {data:players,error:pe}=await admin.from("players").select("id").in("id",ids).eq("active",true).is("archived_at",null).or("current_team_id.eq."+round.team_id+",team_id.eq."+round.team_id);if(pe)return out(400,{error:"Spelers konden niet worden gecontroleerd."});if((players||[]).length!==ids.length)return out(403,{error:"Spelers buiten deze ronde."});}
    const allowed=["technical","tactical","speed_of_action","physical","mentality","match_influence","main_position","specific_position","advice","advice_reasons","advice_explanation","development_signal"];
    const cleanDrafts=drafts.map(x=>{const payload={};for(const k of allowed){if(Object.prototype.hasOwnProperty.call(x.payload||{},k))payload[k]=x.payload[k];}return {invitation_id:id,player_id:String(x.player_id),payload,updated_at:new Date().toISOString()};});
    if(cleanDrafts.length){const {error}=await admin.from("team_player_review_drafts").upsert(cleanDrafts,{onConflict:"invitation_id,player_id"});if(error)return out(400,{error:"Concepten konden niet worden opgeslagen."});}
    return out(200,{saved:cleanDrafts.length});
   }
   const trainerName=String(body.trainer_name||"").trim().slice(0,120);if(!trainerName)return out(400,{error:"Vul eerst je naam in."});
   const rows=Array.isArray(body.reviews)?body.reviews:[];if(!rows.length||rows.length>60)return out(400,{error:"Submit between 1 and 60 player assessments."});
   const validAdvice=["at_level","higher_team","lower_team","no_opinion"],validSignals=["none","interesting","scouting"];
   const ids=rows.map(x=>String(x.player_id||""));if(ids.some(x=>!x)||new Set(ids).size!==ids.length)return out(400,{error:"Invalid or duplicate player."});
   const {data:players,error:pe}=await admin.from("players").select("id").in("id",ids).eq("active",true).is("archived_at",null).or("current_team_id.eq."+round.team_id+",team_id.eq."+round.team_id);if(pe)return out(400,{error:pe.message});if((players||[]).length!==ids.length)return out(403,{error:"One or more players are outside this team."});
   const clean=[];for(const x of rows){
    const advice=String(x.advice||"");if(!validAdvice.includes(advice))return out(400,{error:"Ongeldig traineradvies."});
    const vals=["technical","tactical","speed_of_action","physical","mentality","match_influence"].map(k=>x[k]===null||x[k]===undefined||x[k]===""?null:Number(x[k]));
    const filled=vals.filter(v=>v!==null).length;
    if(advice==="no_opinion"){if(filled!==0&&filled!==6)return out(400,{error:"Bij 'Nog geen mening' laat je alle zes scores leeg of vul je ze alle zes in."});}
    else if(filled!==6)return out(400,{error:"Alle zes scores zijn verplicht bij dit traineradvies."});
    if(vals.some(v=>v!==null&&(!Number.isInteger(v)||v<1||v>5)))return out(400,{error:"Scores moeten tussen 1 en 5 liggen."});
    const reasons=Array.isArray(x.advice_reasons)?x.advice_reasons.map(v=>String(v).slice(0,160)).slice(0,8):[];
    const explanation=String(x.advice_explanation||"").slice(0,2000);
    if(["higher_team","lower_team"].includes(advice)&&(!reasons.length||!explanation.trim()))return out(400,{error:"Bij hoger of lager team zijn reden en toelichting verplicht."});
    const signal=String(x.development_signal||"none");if(!validSignals.includes(signal))return out(400,{error:"Ongeldig ontwikkelingssignaal."});
    if(!String(x.main_position||"").trim()||!String(x.specific_position||"").trim())return out(400,{error:"Hoofdpositie en specifieke positie zijn verplicht."});
    clean.push({round_id:round.id,player_id:String(x.player_id),trainer_id:round.trainer_id,trainer_name:trainerName,season:round.season,team_id:round.team_id,technical:vals[0],tactical:vals[1],speed_of_action:vals[2],physical:vals[3],mentality:vals[4],match_influence:vals[5],advice,advice_reasons:reasons,advice_explanation:explanation,development_signal:signal,main_position:String(x.main_position||"").slice(0,80),specific_position:String(x.specific_position||"").slice(0,100),status:"submitted",submitted_at:new Date().toISOString()});
   }
   const {error:insertError}=await admin.from("team_player_reviews").insert(clean);if(insertError)return out(400,{error:insertError.message});
   await admin.from("team_player_review_drafts").delete().eq("invitation_id",id);
   await admin.from("team_player_review_invitations").update({status:"submitted",submitted_at:new Date().toISOString(),trainer_name:trainerName,submitted_by_name:trainerName,session_token_hash:null,session_expires_at:null}).eq("id",id);
   await admin.from("team_player_review_rounds").update({status:"submitted"}).eq("id",round.id);
   return out(200,{submitted:true,players_assessed:clean.length});
  }
  return out(400,{error:"Unknown action"});
 }catch(_){return out(500,{error:"Invitation service unavailable"});}
});