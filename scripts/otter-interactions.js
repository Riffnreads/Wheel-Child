(()=>{'use strict';
const baby='./assets/Creature_models/Baby_otter_';
const tide='./assets/Creature_models/Otter/Tide_otter_';
const guardian='./assets/Creature_models/Otter/Riverguard_otter_';
let lastStage = -1;
const holder = document.getElementById('petPlaceholder');
const display = document.getElementById('speciesDisplay');
function syncStage(){
 const {wcSpecies, wcScreen} = document.body.dataset;
 if(wcSpecies !== 'otter' || wcScreen !== 'game'){
  if(lastStage === -1)return;
  lastStage = -1;
  return;
 }
 const stage = Number(display.textContent.match(/Stage\s+(\d+)/i)?.[1]) || 1;
 const root = stage >= 3 ? guardian : stage === 2 ? tide : baby;
 if(stage !== lastStage){
  lastStage = stage;
  const wardrobe = document.querySelector('#wcWardrobePreview img.wc-otter-model');
  if(wardrobe)wardrobe.src = root + 'idle.png';
 }
 const img = holder.querySelector('img.wc-otter-model');
 if(!img)return;
 img.classList.toggle('wc-riverguard-model',stage >= 3);
 const idle = root + 'idle.png';
 if(img.getAttribute('src') !== idle)img.src = idle;
}
const observer = new MutationObserver(syncStage);
observer.observe(display,{childList:true,characterData:true,subtree:true});
observer.observe(holder,{childList:true});
observer.observe(document.body,{attributeFilter:['data-wc-species','data-wc-screen']});
syncStage();
})();
