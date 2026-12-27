(function(){
 'use strict';
 const configUrl='./position-traits-config.json';
 const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[()/_-]+/g,' ').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
 const multiValues=new Set(['','multi','all','meerdere','meerdere posities','multi position','multiple','multiple positions']);
 function resolvePosition(position,cfg){
  const p=normalize(position);
  if(multiValues.has(p))return 'all';
  for(const [key,aliases] of Object.entries(cfg.positionMapping||{})){
   if(aliases.some(alias=>{const a=normalize(alias);return p===a||p.startsWith(a+' ');}))return key;
  }
  return null;
 }
 function getTraitOptions(kind,selectedPosition,showAllGroups){
  const cfg=window.ParkhoutPositionTraitsConfig;
  if(!cfg)return [];
  const key=resolvePosition(selectedPosition,cfg);
  const groups=(showAllGroups||key==='all')?cfg.groups:(key?cfg.groups.filter(g=>g.key===key):[]);
  return groups.map(group=>({key:group.key,label:group.label,icon:group.icon,options:Array.isArray(group[kind])?group[kind]:[]}));
 }
 function getVisibleGroups(selectedPosition,showAllGroups){return getTraitOptions('weapons',selectedPosition,showAllGroups);}
 function validateTraitSelection(dialog,name,maxSelections){return [...dialog.querySelectorAll('input[name="'+name+'"]:checked')].length<=maxSelections;}
 function readPosition(form){
  const fields=form?.querySelectorAll('[name="position"],[name="positie"],[name="linie"],[name="speelpositie"],[data-player-position]')||[];
  for(const field of fields){const value=String(field.value??field.getAttribute('data-player-position')??'').trim();if(value)return value;}
  return '';
 }
 function renderDialog(dialogId,kind,name,updateName,cfg){
  const dialog=document.getElementById(dialogId),mount=dialog?.querySelector('[data-trait-groups="'+dialogId+'"]');
  if(!dialog||!mount)return ()=>{};
  const esc=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  mount.innerHTML=cfg.groups.map(group=>'<section data-position-group="'+group.key+'"><h4 style="margin:8px 0;color:#173f70">'+group.icon+' '+esc(group.label)+'</h4><div style="display:grid;gap:9px">'+group[kind].map(value=>'<label style="display:flex;align-items:center;gap:12px;padding:12px 13px;border:1px solid #dce6f1;border-radius:12px;background:#f8fbff;font-weight:650;line-height:1.35;cursor:pointer"><input type="checkbox" name="'+name+'" value="'+esc(value)+'" onchange="'+updateName+'(this)" style="width:20px;height:20px;accent-color:#17477f;flex:0 0 20px"><span>'+esc(value)+'</span></label>').join('')+'</div></section>').join('')+'<p data-no-position-match hidden style="padding:12px;border-radius:10px;background:#fff7e6;color:#80520b;font-size:13px">Deze positie is niet aan een linie gekoppeld. Kies een veldpositie of zet “Toon alle groepen” aan.</p>';
  const toggle=dialog.querySelector('[data-show-all="'+dialogId+'"]');
  function updateVisibility(){
   const position=readPosition(document.getElementById('newPlayerForm'));
   const visible=getTraitOptions(kind,position,!!toggle?.checked),keys=new Set(visible.map(group=>group.key));
   dialog.querySelectorAll('[data-position-group]').forEach(section=>{section.hidden=!keys.has(section.dataset.positionGroup);});
   const noMatch=dialog.querySelector('[data-no-position-match]');if(noMatch)noMatch.hidden=visible.length>0;
  }
  toggle?.addEventListener('change',updateVisibility);
  dialog.addEventListener('close',()=>{if(toggle)toggle.checked=false;updateVisibility();});
  dialog.addEventListener('toggle',updateVisibility);
  updateVisibility();
  return updateVisibility;
 }
 let readyResolve;const ready=new Promise(resolve=>{readyResolve=resolve;});
 window.openPositionTraitsDialog=async function(id){
  await ready;
  const dialog=document.getElementById(id);if(!dialog)return;
  dialog._parkhoutUpdatePositionTraits?.();
  if(typeof dialog.showModal==='function'&&!dialog.open)dialog.showModal();
 };
 fetch(configUrl,{cache:'no-store'}).then(response=>{if(!response.ok)throw new Error('Configuratie niet gevonden ('+response.status+')');return response.json();}).then(cfg=>{
  window.ParkhoutPositionTraitsConfig=cfg;
  const form=document.getElementById('newPlayerForm');
  if(form){
   const weaponUpdate=renderDialog('weaponChoicesDialog','weapons','weapon','updateMainWeaponSelection',cfg);
   const goalUpdate=renderDialog('developmentGoalsDialog','developmentGoals','development_goal','updateDevelopmentGoalSelection',cfg);
   const weaponDialog=document.getElementById('weaponChoicesDialog'),goalDialog=document.getElementById('developmentGoalsDialog');
   if(weaponDialog)weaponDialog._parkhoutUpdatePositionTraits=weaponUpdate;
   if(goalDialog)goalDialog._parkhoutUpdatePositionTraits=goalUpdate;
   const refresh=()=>{weaponUpdate();goalUpdate();};
   form.querySelectorAll('[name="position"],[name="positie"],[name="linie"],[name="speelpositie"],[data-player-position]').forEach(field=>{field.addEventListener('change',refresh);field.addEventListener('input',refresh);});
   refresh();
  }
  readyResolve(true);
 }).catch(error=>{console.error('Positie-filter voor wapens/ontwikkeldoelen kon niet laden:',error);readyResolve(false);});
 window.ParkhoutPositionTraits={getTraitOptions,getVisibleGroups,resolvePosition:position=>resolvePosition(position,window.ParkhoutPositionTraitsConfig||{}),validateTraitSelection};
})();