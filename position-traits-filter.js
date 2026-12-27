(function(){
 'use strict';
 const configUrl='./position-traits-config.json';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function normalize(v){return String(v??'').trim().toLowerCase().replace(/\s+/g,' ');}
 function resolveGroup(position,cfg){
  const p=normalize(position);
  if(!p||['multi','all','meerdere','meerdere posities','multi position','multiple'].includes(p))return null;
  for(const [key,aliases] of Object.entries(cfg.positionMapping||{}))if(aliases.some(a=>normalize(a)===p))return key;
  return null;
 }
 function getVisibleGroups(position,showAll,cfg){const key=resolveGroup(position,cfg);return showAll||!key?cfg.groups:cfg.groups.filter(g=>g.key===key);}
 function getTraitOptions(kind,group){return group[kind]||[];}
 function validateTraitSelection(dialog,name,max){const checked=[...dialog.querySelectorAll('input[name="'+name+'"]:checked')];return checked.length<=max;}
 function render(dialogId,kind,name,updateName,countId,cfg){
  const dialog=document.getElementById(dialogId),mount=dialog?.querySelector('[data-trait-groups="'+dialogId+'"]');if(!dialog||!mount)return;
  mount.innerHTML=cfg.groups.map(group=>'<section data-position-group="'+group.key+'"><h4 style="margin:8px 0;color:#173f70">'+group.icon+' '+esc(group.label)+'</h4><div style="display:grid;gap:9px">'+getTraitOptions(kind,group).map(value=>'<label style="display:flex;align-items:center;gap:12px;padding:12px 13px;border:1px solid #dce6f1;border-radius:12px;background:#f8fbff;font-weight:650;line-height:1.35;cursor:pointer"><input type="checkbox" name="'+name+'" value="'+esc(value)+'" onchange="'+updateName+'(this)" style="width:20px;height:20px;accent-color:#17477f;flex:0 0 20px"><span>'+esc(value)+'</span></label>').join('')+'</div></section>').join('');
  const toggle=dialog.querySelector('[data-show-all="'+dialogId+'"]');
  function updateVisibility(){const position=document.querySelector('#newPlayerForm select[name="position"]')?.value||'';const visible=getVisibleGroups(position,!!toggle?.checked,cfg);const keys=new Set(visible.map(g=>g.key));dialog.querySelectorAll('[data-position-group]').forEach(section=>{section.hidden=!keys.has(section.dataset.positionGroup);});}
  toggle?.addEventListener('change',updateVisibility);
  dialog.addEventListener('show',updateVisibility);
  dialog.addEventListener('close',()=>{if(toggle)toggle.checked=false;updateVisibility();});
  dialog.dataset.positionFilterBound='1';
  return updateVisibility;
 }
 fetch(configUrl).then(r=>{if(!r.ok)throw new Error('Configuratie niet gevonden');return r.json();}).then(cfg=>{
  const form=document.getElementById('newPlayerForm');if(!form)return;
  const weaponUpdate=render('weaponChoicesDialog','weapons','weapon','updateMainWeaponSelection','weaponChoiceCount',cfg);
  const goalUpdate=render('developmentGoalsDialog','goals','development_goal','updateDevelopmentGoalSelection','developmentGoalsChoiceCount',cfg);
  const position=form.querySelector('select[name="position"]');
  const refresh=()=>{weaponUpdate?.();goalUpdate?.();};
  position?.addEventListener('change',refresh);refresh();
  ['weaponChoicesDialog','developmentGoalsDialog'].forEach(id=>{const d=document.getElementById(id);d?.addEventListener('click',e=>{if(e.target===d)refresh();});});
 }).catch(e=>console.error('Positie-filter voor wapens/ontwikkeldoelen kon niet laden:',e));
 window.ParkhoutPositionTraits={getVisibleGroups,getTraitOptions,validateTraitSelection};
})();
