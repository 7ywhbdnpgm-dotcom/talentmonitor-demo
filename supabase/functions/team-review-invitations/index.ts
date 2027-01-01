import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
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

  // Central trainer route: one public entry point, fixed encrypted code per team.
  if(["central_teams","central_start","central_verify_players","central_release_code","central_verify_code"].includes(action)){
   if(keyResult.error||!keyHex)return out(500,{error:"Encryption key unavailable"});
   const key=await crypto.subtle.importKey("raw",unhex(keyHex),{name:"AES-GCM"},false,["encrypt","decrypt"]);
   if(action==="central_teams"){
    const {data:teams,error}=await admin.from("teams").select("id,name,age_category").eq("active",true).not("age_category","is",null).order("name");
    if(error)return out(500,{error:"Teams unavailable"});
    const {data:round}=await admin.from("team_player_review_rounds").select("id,season,period").is("team_id",null).in("status",["planned","sent","in_progress"]).order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(!round)return out(409,{error:"Er is momenteel geen open beoordelingsronde."});
    return out(200,{teams:teams||[],round:{id:round.id,season:round.season,period:round.period}});
   }
   if(action==="central_start"){
    const teamId=String(body.team_id||"");
    const {data:round}=await admin.from("team_player_review_rounds").select("id,season,period,created_by").is("team_id",null).in("status",["planned","sent","in_progress"]).order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(!round||!teamId)return out(400,{error:"Selecteer een team en controleer de beoordelingsronde."});
    if(!round.created_by)return out(500,{error:"De centrale beoordelingsronde heeft geen geldige beheerder. Neem contact op met de hoofdscout."});
    const {data:team}=await admin.from("teams").select("id,name,active,age_category").eq("id",teamId).maybeSingle();
    if(!team||team.active!==true||!team.age_category)return out(404,{error:"Actief team niet gevonden."});
    const {data:fixed}=await admin.from("team_player_review_team_codes").select("team_id,season,code_hash").eq("team_id",teamId).maybeSingle();
    if(!fixed||fixed.season!==round.season)return out(503,{error:"De vaste teamcode is nog niet door de hoofdscout ingesteld."});
    const {data:submitted}=await admin.from("team_player_review_invitations").select("id").eq("round_id",round.id).eq("team_id",teamId).eq("status","submitted").limit(1);
    if(submitted?.length)return out(409,{error:"Voor dit team is de beoordeling al ingeleverd."});
    const id=crypto.randomUUID(),session=tokenString(rand(32)),token=tokenString(rand(32)),expiry=new Date(Date.now()+2*3600000).toISOString();
    const {error}=await admin.from("team_player_review_invitations").insert({id,round_id:round.id,team_id:teamId,token_hash:await hash("invite:"+token),status:"pending",expires_at:new Date(Date.now()+4*3600000).toISOString(),created_by:round.created_by,trainer_name:null,access_code_hash:await hash("code:"+id+":central-pending"),access_code_ciphertext:"00",access_code_nonce:"000000000000000000000000",access_code_key_version:1,failed_attempts:0,session_token_hash:await hash("session:"+session),session_expires_at:expiry,player_check_attempts:0});
    if(error)return out(500,{error:"Centrale toegang kon niet worden gestart."});
    return out(200,{invitation_id:id,access_session:session,team_name:team.name,round:{season:round.season,period:round.period}});
   }
   const id=String(body.invitation_id||""),session=String(body.access_session||"");
   if(!id||!session)return out(401,{error:"Start de teamcontrole opnieuw."});
   const {data:inv}=await admin.from("team_player_review_invitations").select("id,round_id,team_id,status,expires_at,session_token_hash,session_expires_at,player_check_started_at,player_check_attempts,player_check_locked_until,player_check_verified_at").eq("id",id).maybeSingle();
   if(!inv||inv.status!=="pending"||new Date(inv.expires_at).getTime()<Date.now()||await hash("session:"+session)!==inv.session_token_hash||new Date(inv.session_expires_at||0).getTime()<Date.now())return out(401,{error:"De sessie is verlopen. Begin opnieuw."});
   if(inv.player_check_locked_until&&new Date(inv.player_check_locked_until).getTime()>Date.now())return out(429,{error:"De teamcontrole is tijdelijk geblokkeerd. Probeer het later opnieuw."});
   if(action==="central_verify_players"){
    const a=String(body.player_one||"").trim().toLocaleLowerCase("nl-NL").replace(/\\s+/g," "),b=String(body.player_two||"").trim().toLocaleLowerCase("nl-NL").replace(/\\s+/g," ");
    if(a.length<2||b.length<2||a===b)return out(400,{error:"Vul twee verschillende voornamen in."});
    const {data:players,error}=await admin.from("players").select("full_name").eq("active",true).is("archived_at",null).or("current_team_id.eq."+inv.team_id+",team_id.eq."+inv.team_id);
    if(error)return out(500,{error:"Spelers konden niet worden gecontroleerd."});
    const firstNames=new Set((players||[]).map(p=>String(p.full_name||"").trim().split(/\\s+/)[0].toLocaleLowerCase("nl-NL")));
    if(!firstNames.has(a)||!firstNames.has(b)){
     const attempts=Number(inv.player_check_attempts||0)+1,locked=attempts>=3?new Date(Date.now()+15*60000).toISOString():null;
     await admin.from("team_player_review_invitations").update({player_check_attempts:Math.min(attempts,3),player_check_locked_until:locked}).eq("id",id);
     return out(attempts>=3?429:401,{error:"De teamcontrole is niet gelukt. Controleer de namen en probeer opnieuw.",attempts_remaining:Math.max(0,3-attempts)});
    }
    await admin.from("team_player_review_invitations").update({player_check_verified_at:new Date().toISOString()}).eq("id",id);
    return out(200,{verified:true});
   }
   if(!inv.player_check_verified_at)return out(403,{error:"Noem eerst twee juiste voornamen uit dit team."});
   const {data:fixed}=await admin.from("team_player_review_team_codes").select("season,code_hash,code_ciphertext,code_nonce,failed_attempts,locked_until").eq("team_id",inv.team_id).maybeSingle();
   const {data:round}=await admin.from("team_player_review_rounds").select("season").eq("id",inv.round_id).maybeSingle();
   if(!fixed||!round||fixed.season!==round.season)return out(503,{error:"De vaste teamcode is niet beschikbaar. Neem contact op met de hoofdscout."});
   if(action==="central_release_code"){
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(fixed.code_nonce)},key,unhex(fixed.code_ciphertext));
    return out(200,{access_code:new TextDecoder().decode(plain)});
   }
   if(fixed.locked_until&&new Date(fixed.locked_until).getTime()>Date.now())return out(429,{error:"De toegangscode is tijdelijk geblokkeerd. Neem contact op met de hoofdscout."});
   const code=String(body.access_code||"");
   if(!/^\\d{6}$/.test(code)||await hash("team-code:"+inv.team_id+":"+fixed.season+":"+code)!==fixed.code_hash){
    const attempts=Number(fixed.failed_attempts||0)+1,locked=attempts>=5?new Date(Date.now()+15*60000).toISOString():null;
    await admin.from("team_player_review_team_codes").update({failed_attempts:Math.min(attempts,5),locked_until:locked}).eq("team_id",inv.team_id);
    return out(attempts>=5?429:401,{error:"De toegangscode klopt niet."});
   }
   await admin.from("team_player_review_team_codes").update({failed_attempts:0,locked_until:null}).eq("team_id",inv.team_id);
   return out(200,{verified:true});
  }
  if(["provision_team_codes","recover_team_codes"].includes(action)){
   const auth=req.headers.get("Authorization")||"",uc=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
   const {data:{user}}=await uc.auth.getUser();if(!user)return out(401,{error:"Authentication required"});
   const {data:p}=await admin.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
   if(!p?.active||p.role!=="head_scout")return out(403,{error:"Head scout access required"});
   if(keyResult.error||!keyHex)return out(500,{error:"Encryption key unavailable"});
   const key=await crypto.subtle.importKey("raw",unhex(keyHex),{name:"AES-GCM"},false,["encrypt","decrypt"]);
   const requestedRoundId=String(body.round_id||"");
   const roundQuery=admin.from("team_player_review_rounds").select("id,season,period").is("team_id",null);
   const {data:round,error:roundError}=requestedRoundId
    ? await roundQuery.eq("id",requestedRoundId).maybeSingle()
    : await roundQuery.order("created_at",{ascending:false}).limit(1).maybeSingle();
   if(roundError)return out(500,{error:"Centrale beoordelingsronde kon niet worden gecontroleerd: "+roundError.message});
   if(!round)return out(409,{error:"Geen centrale beoordelingsronde gevonden. Maak eerst een centrale ronde aan en vernieuw dit scherm."});
   if(action==="provision_team_codes"){
    const {data:teams,error}=await admin.from("teams").select("id").eq("active",true).not("age_category","is",null);
    if(error)return out(500,{error:"Teams unavailable"});
    let created=0;
    for(const t of teams||[]){
     const {data:existing}=await admin.from("team_player_review_team_codes").select("team_id").eq("team_id",t.id).maybeSingle();
     if(existing)continue;
     const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0"),iv=rand(12),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,te.encode(code));
     const {error:insertError}=await admin.from("team_player_review_team_codes").insert({team_id:t.id,season:round.season,code_hash:await hash("team-code:"+t.id+":"+round.season+":"+code),code_ciphertext:hex(new Uint8Array(cipher)),code_nonce:hex(iv),key_version:1,updated_by:user.id});
     if(insertError)return out(500,{error:"Teamcode voor een team kon niet worden opgeslagen: "+insertError.message});
     created++;
    }
    return out(200,{created,season:round.season});
   }
   const {data:rows,error}=await admin.from("team_player_review_team_codes").select("team_id,season,code_ciphertext,code_nonce").eq("season",round.season);
   if(error)return out(500,{error:"Codes unavailable"});
   const items=[];for(const row of rows||[]){const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(row.code_nonce)},key,unhex(row.code_ciphertext));items.push({team_id:row.team_id,season:row.season,access_code:new TextDecoder().decode(plain)});}
   return out(200,{codes:items});
  }
  if(["create","list","recover","revoke"].includes(action)){
   const auth=req.headers.get("Authorization")||"",uc=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
   const {data:{user}}=await uc.auth.getUser();if(!user)return out(401,{error:"Authentication required"});
   const {data:p}=await admin.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
   if(!p?.active||p.role!=="head_scout")return out(403,{error:"Head scout access required"});
   if(keyResult.error||!keyHex)return out(500,{error:"Encryption key unavailable"});
   const key=await crypto.subtle.importKey("raw",unhex(keyHex),{name:"AES-GCM"},false,["encrypt","decrypt"]);
   if(action==="create"){
    const roundId=String(body.round_id||""),teamId=String(body.team_id||""),name=String(body.trainer_name||"Nog niet ingevuld").trim()||"Nog niet ingevuld",phone=String(body.trainer_phone||"").trim();
    if(!roundId||!teamId)return out(400,{error:"Round and team required"});
    const {data:round}=await admin.from("team_player_review_rounds").select("id,season,period,team_id").eq("id",roundId).maybeSingle();if(!round)return out(404,{error:"Round not found"});if(round.team_id!==null)return out(409,{error:"This invitation requires a central all-teams round."});const {data:team}=await admin.from("teams").select("id,name,active,age_category").eq("id",teamId).maybeSingle();if(!team||team.active!==true||!team.age_category)return out(404,{error:"Active O8–O19 team not found"});const {data:submitted}=await admin.from("team_player_review_invitations").select("id").eq("round_id",roundId).eq("team_id",teamId).eq("status","submitted").limit(1);if(submitted?.length)return out(409,{error:"This team has already submitted its review for this period."});
    await admin.from("team_player_review_invitations").update({status:"revoked",session_token_hash:null,session_expires_at:null}).eq("round_id",roundId).eq("team_id",teamId).eq("status","pending");
    const id=crypto.randomUUID(),token=tokenString(rand(32)),code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0");
    const iv=rand(12),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,te.encode(code));
    const {data:inv,error}=await admin.from("team_player_review_invitations").insert({id,round_id:roundId,team_id:teamId,token_hash:await hash("invite:"+token),status:"pending",expires_at:new Date(Date.now()+7*86400000).toISOString(),created_by:user.id,trainer_name:name,trainer_phone:phone||null,access_code_hash:await hash("code:"+id+":"+code),access_code_ciphertext:hex(new Uint8Array(cipher)),access_code_nonce:hex(iv),access_code_key_version:1,failed_attempts:0}).select("id,round_id,team_id,status,expires_at,trainer_name,trainer_phone,created_at").single();
    if(error)return out(400,{error:error.message});await admin.from("team_player_review_rounds").update({status:"sent"}).eq("id",roundId);return out(200,{invitation:inv,token,access_code:code});
   }
   if(action==="revoke"){const invitationId=String(body.invitation_id||"");if(!invitationId)return out(400,{error:"Invitation id required"});const {error}=await admin.from("team_player_review_invitations").update({status:"revoked",session_token_hash:null,session_expires_at:null}).eq("id",invitationId).eq("status","pending");if(error)return out(400,{error:error.message});return out(200,{revoked:true});}
   let q=admin.from("team_player_review_invitations").select("id,round_id,team_id,status,expires_at,trainer_name,trainer_phone,failed_attempts,locked_until,created_at,access_code_ciphertext,access_code_nonce");
   if(body.round_id)q=q.eq("round_id",String(body.round_id));if(body.team_id)q=q.eq("team_id",String(body.team_id));if(body.invitation_id)q=q.eq("id",String(body.invitation_id));
   const {data:rows,error}=await q.order("created_at",{ascending:false});if(error)return out(400,{error:error.message});
   const items=[];for(const row of rows||[]){const item={...row};if(action==="recover"||body.include_codes===true){if(!row.access_code_ciphertext||row.access_code_ciphertext==="00"||!row.access_code_nonce||row.access_code_nonce.length!==24)continue;const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(row.access_code_nonce)},key,unhex(row.access_code_ciphertext));item.access_code=new TextDecoder().decode(plain);}delete item.access_code_ciphertext;delete item.access_code_nonce;items.push(item);}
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
   let {data:inv}=await admin.from("team_player_review_invitations").select("id,round_id,team_id,status,expires_at,session_token_hash,session_expires_at,trainer_name,player_check_started_at,player_check_attempts,player_check_locked_until,player_check_verified_at").eq("id",id).maybeSingle();
   if(!inv||inv.status!=="pending"||new Date(inv.expires_at).getTime()<Date.now()||!inv.session_token_hash||new Date(inv.session_expires_at||0).getTime()<Date.now()||await hash("session:"+session)!==inv.session_token_hash)return out(401,{error:"Trainer session expired. Verify the invitation again."});
   const {data:round}=await admin.from("team_player_review_rounds").select("id,season,period,trainer_id").eq("id",inv.round_id).maybeSingle();const {data:team}=await admin.from("teams").select("name").eq("id",inv.team_id).maybeSingle();const teamType=/-1$/i.test(String(team?.name||""))?"selection":"recreational";
   if(!round)return out(400,{error:"Review round not found."});
   if(inv.player_check_locked_until&&new Date(inv.player_check_locked_until).getTime()>Date.now())return out(429,{error:"De teamcontrole is tijdelijk geblokkeerd. Vraag de hoofdscout om hulp."});
   if(action==="start_player_check"){
    if(inv.player_check_verified_at)return out(200,{started:true,verified:true,team_name:team?.name});
    const now=Date.now(),started=inv.player_check_started_at?new Date(inv.player_check_started_at).getTime():0;
    if(started&&now-started<=120000)return out(200,{started:true,expires_at:new Date(started+120000).toISOString(),team_name:team?.name});
    let attempts=Number(inv.player_check_attempts||0);
    if(started&&now-started>120000)attempts++;
    if(attempts>=3){await admin.from("team_player_review_invitations").update({player_check_attempts:3,player_check_locked_until:new Date(now+15*60000).toISOString()}).eq("id",id);return out(429,{error:"De tijd is verstreken. De teamcontrole is 15 minuten geblokkeerd."});}
    const expires=new Date(now+120000).toISOString();
    await admin.from("team_player_review_invitations").update({player_check_started_at:new Date(now).toISOString(),player_check_attempts:attempts}).eq("id",id);
    return out(200,{started:true,expires_at:expires,attempts_remaining:3-attempts,team_name:team?.name});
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
    const {data:players,error:playerError}=await admin.from("players").select("full_name").eq("active",true).is("archived_at",null).or("current_team_id.eq."+inv.team_id+",team_id.eq."+inv.team_id);
    if(playerError)return out(500,{error:"Spelers konden niet worden gecontroleerd."});
    const firstNames=new Set((players||[]).map(p=>String(p.full_name||"").trim().split(/\s+/)[0].toLocaleLowerCase("nl-NL")));
    const passed=firstNames.has(a)&&firstNames.has(b);
    if(!passed){
     const attempts=Number(inv.player_check_attempts||0)+1,locked=attempts>=3?new Date(Date.now()+15*60000).toISOString():null;
     await admin.from("team_player_review_invitations").update({player_check_attempts:Math.min(attempts,3),player_check_started_at:null,player_check_locked_until:locked}).eq("id",id);
     return out(attempts>=3?429:401,{error:"De teamcontrole is niet gelukt. Controleer de namen en probeer opnieuw.",attempts_remaining:Math.max(0,3-attempts)});
    }
    await admin.from("team_player_review_invitations").update({player_check_verified_at:new Date().toISOString()}).eq("id",id);
    return out(200,{verified:true});
   }
   if(!inv.player_check_verified_at)return out(403,{error:"Voltooi eerst de teamcontrole met twee spelersnamen."});

   ({data:inv}=await admin.from("team_player_review_invitations").select("id,round_id,team_id,status,expires_at,session_token_hash,session_expires_at,trainer_name").eq("id",id).maybeSingle());
   if(!inv||inv.status!=="pending"||new Date(inv.expires_at).getTime()<Date.now()||!inv.session_token_hash||new Date(inv.session_expires_at||0).getTime()<Date.now()||await hash("session:"+session)!==inv.session_token_hash)return out(401,{error:"Trainer session expired. Verify the invitation again."});

   if(!round)return out(400,{error:"Review round not found."});
   if(action==="form_data"){
    const {data:players,error}=await admin.from("players").select("id,full_name,position").eq("active",true).is("archived_at",null).or("current_team_id.eq."+inv.team_id+",team_id.eq."+inv.team_id).order("full_name");
    if(error)return out(400,{error:error.message});
    return out(200,{round:{season:round.season,period:round.period,team_name:team?.name,team_type:teamType,trainer_name:inv.trainer_name},players:players||[]});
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
    if(ids.length){const {data:players,error:pe}=await admin.from("players").select("id").in("id",ids).eq("active",true).is("archived_at",null).or("current_team_id.eq."+inv.team_id+",team_id.eq."+inv.team_id);if(pe)return out(400,{error:"Spelers konden niet worden gecontroleerd."});if((players||[]).length!==ids.length)return out(403,{error:"Spelers buiten deze ronde."});}
    const allowed=["technical","tactical","speed_of_action","physical","mentality","match_influence","main_position","specific_position","advice","advice_reasons","advice_explanation","development_signal"];
    const cleanDrafts=drafts.map(x=>{const payload={};for(const k of allowed){if(Object.prototype.hasOwnProperty.call(x.payload||{},k))payload[k]=x.payload[k];}return {invitation_id:id,player_id:String(x.player_id),payload,updated_at:new Date().toISOString()};});
    if(cleanDrafts.length){const {error}=await admin.from("team_player_review_drafts").upsert(cleanDrafts,{onConflict:"invitation_id,player_id"});if(error)return out(400,{error:"Concepten konden niet worden opgeslagen."});}
    return out(200,{saved:cleanDrafts.length});
   }
   const trainerName=String(body.trainer_name||"").trim().slice(0,120);if(!trainerName)return out(400,{error:"Vul eerst je naam in."});
   const rows=Array.isArray(body.reviews)?body.reviews:[];if(!rows.length||rows.length>60)return out(400,{error:"Submit between 1 and 60 player assessments."});
   const validAdvice=["at_level","higher_team","lower_team","no_opinion"],validSignals=["none","interesting","scouting"];
   const ids=rows.map(x=>String(x.player_id||""));if(ids.some(x=>!x)||new Set(ids).size!==ids.length)return out(400,{error:"Invalid or duplicate player."});
   const {data:players,error:pe}=await admin.from("players").select("id").in("id",ids).eq("active",true).is("archived_at",null).or("current_team_id.eq."+inv.team_id+",team_id.eq."+inv.team_id);if(pe)return out(400,{error:pe.message});if((players||[]).length!==ids.length)return out(403,{error:"One or more players are outside this team."});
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
    clean.push({round_id:round.id,player_id:String(x.player_id),trainer_id:round.trainer_id,trainer_name:trainerName,season:round.season,team_id:inv.team_id,technical:vals[0],tactical:vals[1],speed_of_action:vals[2],physical:vals[3],mentality:vals[4],match_influence:vals[5],advice,advice_reasons:reasons,advice_explanation:explanation,development_signal:signal,main_position:String(x.main_position||"").slice(0,80),specific_position:String(x.specific_position||"").slice(0,100),status:"submitted",submitted_at:new Date().toISOString()});
   }
   const {error:insertError}=await admin.from("team_player_reviews").insert(clean);if(insertError)return out(400,{error:insertError.message});
   await admin.from("team_player_review_drafts").delete().eq("invitation_id",id);
   await admin.from("team_player_review_invitations").update({status:"submitted",submitted_at:new Date().toISOString(),trainer_name:trainerName,submitted_by_name:trainerName,session_token_hash:null,session_expires_at:null}).eq("id",id);
   const {data:remaining}=await admin.from("team_player_review_invitations").select("id").eq("round_id",round.id).eq("status","pending");await admin.from("team_player_review_rounds").update({status:(remaining||[]).length?"in_progress":"submitted"}).eq("id",round.id);
   return out(200,{submitted:true,players_assessed:clean.length});
  }
  return out(400,{error:"Unknown action"});
 }catch(err){console.error("team-review-invitations failure:",err instanceof Error?err.message:String(err));return out(500,{error:"Invitation service unavailable"});}
});