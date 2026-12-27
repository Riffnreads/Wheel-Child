(()=>{'use strict';
const KEY='wheel-child-prototype-v01';const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
const status=document.getElementById('evolution');if(!status)return;
const button=document.createElement('button');button.type='button';button.id='wcOtterEvolveButton';button.textContent='Evolve into Tide Otter';status.insertAdjacentElement('afterend',button);
let busy=false;
const evolutionPoints=state=>{
 const local=Number(state.books)||0;
 return local+(window.wc292HostedEvolution?.('otter',local)||0);
};
function sync(){if(window.wc247gHubGroup)return;const state=read();const otter=document.body.dataset.wcSpecies==='otter';const points=evolutionPoints(state);const evolved=Math.max(Number(state.otterEvolvedStage)||0,Number(state.happinessEvolutionUnlocked)||0);const next=evolved<1?1:evolved<2?2:0;const ready=otter&&next>0&&points>=(next===1?2:4)&&!busy;button.textContent=next===2?'Evolve into River Guardian':'Evolve into Tide Otter';button.classList.toggle('wc-ready',ready);button.disabled=!ready;if(ready)status.textContent=next===2?'River Guardian evolution ready! Tap Evolve when you are ready.':'Tide Otter evolution ready! Tap Evolve when you are ready.';}

function runGuardianCinema(panel,target){
 const scene=document.createElement('div');scene.id='wcGuardianCinema';scene.setAttribute('role','img');scene.setAttribute('aria-label','The river surges and parts as Tide Otter awakens as River Guardian');
 for(const cls of ['back','film','new','idle','flood','left','right','core','runes','eye a','eye b','shock','wipe','title']){const el=document.createElement('div');el.className='wc-gc-'+cls.split(' ').join(' wc-gc-');if(cls.startsWith('eye '))el.classList.add(cls.split(' ')[1]);if(cls==='title')el.textContent='RIVER GUARDIAN AWAKENED';scene.appendChild(el)}
 for(let i=0;i<26;i++){const el=document.createElement('i');el.className='wc-gc-drop';el.style.setProperty('--x',((i*37)%97)+'%');el.style.setProperty('--y',((i*19)%88)+'%');el.style.setProperty('--sz',(3+i%5*2)+'px');el.style.setProperty('--delay',(4.5+(i%9)*.22)+'s');scene.appendChild(el)}
 const bgProbe=new Image();bgProbe.onload=()=>scene.style.setProperty('--wc-guardian-background',"url('./assets/Backgrounds/Riverguard_environment.png')");bgProbe.src='./assets/Backgrounds/Riverguard_environment.png';
 panel.appendChild(scene);
 let committed=false;const commit=()=>{if(committed)return;committed=true;const latest=read();latest.otterEvolvedStage=Math.max(2,Number(latest.otterEvolvedStage)||0);localStorage.setItem(KEY,JSON.stringify(latest));window.dispatchEvent(new Event('wheelchild:otter-evolved'));const display=document.getElementById('speciesDisplay');if(display)display.textContent='River Guardian · Stage 3';window.WheelChildArt?.renderCurrent()};
 const finish=()=>{commit();scene.remove();busy=false;sync()};
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return}
 setTimeout(commit,7400);setTimeout(finish,9500);
}
button.addEventListener('click',()=>{if(window.wc247gHubGroup)return;const state=read();const current=Math.max(Number(state.otterEvolvedStage)||0,Number(state.happinessEvolutionUnlocked)||0);const target=current+1;if(busy||document.body.dataset.wcSpecies!=='otter'||target>2||evolutionPoints(state)<(target===1?2:4))return;
const panel=document.querySelector('.stage');if(!panel)return;busy=true;sync();if(target===2){runGuardianCinema(panel,target);return;}
const scene=document.createElement('div');scene.id='wcOtterEvolveScene';scene.setAttribute('aria-label',target===2?'Ancient river currents surround Tide Otter as it evolves into River Guardian':'Water gathers around your otter as it evolves into Tide Otter');
for(let i=0;i<3;i++){const ripple=document.createElement('span');ripple.className='wc-water-ripple';ripple.style.setProperty('--delay',(i*.43)+'s');scene.appendChild(ripple)}
const orb=document.createElement('div');orb.className='wc-water-orb';scene.appendChild(orb);
for(let i=0;i<18;i++){const drop=document.createElement('span');drop.className='wc-water-droplet';const angle=i*2.399963;const r=17+(i%5)*6;drop.style.setProperty('--x',(50+Math.cos(angle)*r)+'%');drop.style.setProperty('--y',(52+Math.sin(angle)*r*.75)+'%');drop.style.setProperty('--size',(4+i%4*2)+'px');drop.style.setProperty('--delay',((i%6)*.09)+'s');scene.appendChild(drop)}
const name=document.createElement('div');name.className='wc-evolve-name';name.textContent=target===2?'River Guardian':'Tide Otter';scene.appendChild(name);panel.appendChild(scene);
let committed=false;
const reveal=()=>{if(committed)return;committed=true;const latest=read();latest.otterEvolvedStage=Math.max(target,Number(latest.otterEvolvedStage)||0);localStorage.setItem(KEY,JSON.stringify(latest));window.dispatchEvent(new Event('wheelchild:otter-evolved'));const display=document.getElementById('speciesDisplay');if(display)display.textContent=target===2?'River Guardian · Stage 3':'Tide Otter · Stage 2';window.WheelChildArt?.renderCurrent();};
const finish=()=>{reveal();scene.remove();busy=false;sync()};
if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return}
setTimeout(reveal,2600);
setTimeout(finish,4600);
});
new MutationObserver(sync).observe(document.getElementById('speciesDisplay'),{childList:true,subtree:true});
window.addEventListener('wheelchild:render',sync);window.addEventListener('storage',sync);
setInterval(sync,1100);sync();
})();