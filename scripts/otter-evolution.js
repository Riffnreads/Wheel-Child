(()=>{'use strict';
const KEY='wheel-child-prototype-v01';const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
const status=document.getElementById('evolution');if(!status)return;
const button=document.createElement('button');button.type='button';button.id='wcOtterEvolveButton';button.textContent='Evolve into Tide Otter';document.getElementById('wcHubCareStatus').before(button);
const evolutionPoints=state=>{
 const local=Number(state.books)||0;
 return local+(window.wc292HostedEvolution?.('otter',local)||0);
};
let soloOffer=null;
function sync(){
 if(document.body.dataset.wcSolo==='true'){
  soloOffer=window.wcSoloEvolutionOffer?.()||null;
  button.classList.toggle('wc-ready',!!soloOffer);
  button.disabled=!soloOffer;
  if(soloOffer){
   button.textContent='Evolve into '+soloOffer.form;
   const text=soloOffer.form+' evolution ready! Tap Evolve when you are ready.';
   if(status.textContent!==text)status.textContent=text;
  }
  return;
 }
 soloOffer=null;
 if(window.wc247gHubGroup||document.body.dataset.wcSolo!=='true'&&(window.wcBuddySuppressLocalEvolve?.()??true)){button.classList.remove('wc-ready');button.disabled=true;return;}const state=read();const otter=document.body.dataset.wcSpecies==='otter';const points=evolutionPoints(state);const evolved=Math.max(Number(state.otterEvolvedStage)||0,Number(state.happinessEvolutionUnlocked)||0);const next=evolved<1?1:evolved<2?2:0;const ready=otter&&next>0&&points>=(next===1?2:4)&&!window.WheelChildEvolution?.running();button.textContent=next===2?'Evolve into River Guardian':'Evolve into Tide Otter';button.classList.toggle('wc-ready',ready);button.disabled=!ready;if(ready)status.textContent=next===2?'River Guardian evolution ready! Tap Evolve when you are ready.':'Tide Otter evolution ready! Tap Evolve when you are ready.';}

button.addEventListener('click',()=>{
 if(document.body.dataset.wcSolo==='true'){
  const offer=soloOffer;soloOffer=null;
  button.disabled=true;button.classList.remove('wc-ready');
  window.wcConfirmSoloEvolution?.(offer);
  sync();return;
 }
 if(window.wc247gHubGroup||document.body.dataset.wcSolo!=='true'&&(window.wcBuddySuppressLocalEvolve?.()??true))return;
 const state=read();
 const current=Math.max(Number(state.otterEvolvedStage)||0,Number(state.happinessEvolutionUnlocked)||0);
 const target=current+1;
 if(window.WheelChildEvolution?.running()||document.body.dataset.wcSpecies!=='otter'||target>2
   ||evolutionPoints(state)<(target===1?2:4))return;
 state.otterEvolvedStage=target;
 if(!window.wcAdventureGuard.setItem(KEY,JSON.stringify(state)))return;
 window.dispatchEvent(new Event('wheelchild:otter-evolved'));
 window.wcCloudSaveNow?.().catch(()=>{});
 sync();
});
new MutationObserver(sync).observe(document.getElementById('speciesDisplay'),{childList:true,subtree:true});
document.addEventListener('wc:evolution-presentation',sync);window.addEventListener('wheelchild:render',sync);window.addEventListener('storage',sync);
setInterval(sync,1100);sync();
})();