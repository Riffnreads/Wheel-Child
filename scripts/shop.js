(()=>{'use strict';
const species=['Cat','Otter','Wolf','Griffin','Dragon','Phoenix','Leviathan'];
const items=[
['accessories','🎩','Wizard Hat','Classic magical headwear',null],
['accessories','👑','Royal Crown','Regal headwear',null],
['accessories','🕶️','Aviator Shades','Legendary levels of cool',null],
['accessories','👓','Reading Glasses','For the serious bookworm',null],
['apparel','🧣','Traveler’s Scarf','Cozy neckwear',null],
['apparel','🧥','Adventurer Jacket','Little explorer’s outerwear',['Cat','Otter']],
['apparel','🥾','Armored Paw Boots','Battle-ready footwear',['Wolf','Griffin']],
['apparel','🛡️','Dreadwolf War Harness','Blackened steel and dark leather',['Wolf']],
['apparel','⚔️','Skybreaker Battle Harness','Legendary flight-ready armor',['Griffin']],
['apparel','🛡️','Runebound War Harness','Arcane battle regalia',['Wolf','Griffin']],
['accessories','🪽','Wing Ornaments','Decorative wing fittings',['Griffin','Dragon','Phoenix']],
['accessories','🎒','Explorer’s Satchel','A tiny bag for big adventures',['Cat','Otter']],
['jewelry','💍','Nose Ring','An intimidating finishing touch',['Wolf','Dragon','Leviathan']],
['jewelry','✨','Ear Cuffs','A little metallic sparkle',['Cat','Otter','Wolf','Griffin','Dragon']],
['jewelry','💎','Horn Rings','Ornaments for mighty horns',['Dragon','Leviathan']],
['jewelry','🔱','Fin Jewelry','Treasures of the deep',['Leviathan']],
['jewelry','🌟','Feather Charms','A celestial adornment',['Phoenix','Griffin']],
['jewelry','📿','Ancient Pendant','A mysterious relic',null],
['habitats','🌲','Enchanted Forest','A peaceful woodland retreat',null],
['habitats','📚','Scholar’s Library','Warm lamplight and endless books',null],
['habitats','🌙','Moonlit Lake','Starlight on still water',null],
['habitats','🏡','Cottage Garden','A quiet place to unwind',null],
['effects','✨','Starlight Aura','A halo of tiny stars',null],
['effects','🔥','Ember Aura','Warm floating embers',null],
['effects','❄️','Frost Aura','Soft drifting snowflakes',null],
['effects','🌿','Nature Aura','Leaves in a gentle breeze',null],
['effects','💜','Arcane Aura','Whispers of magical light',null]
];
function eligibility(allowed){if(!allowed)return'All creatures';if(allowed.length===1)return allowed[0]+' only';const excluded=species.filter(x=>!allowed.includes(x));return excluded.length===1?excluded[0]+' not eligible':allowed.join(' / ')+' only'}
const init=()=>{const shop=document.getElementById('wcShopScreen'),open=document.getElementById('companionShop'),back=document.getElementById('wcShopBack'),grid=document.getElementById('wcShopGrid');if(!shop||!open||!back||!grid)return;const shell=document.getElementById('gameShell');const children=[...shell.children];const original=new Map();
function close(){shop.hidden=true;for(const [el,hidden] of original)el.hidden=hidden;window.scrollTo({top:0,behavior:'smooth'})}
let chosen='Cat',category='all';
function show(){
 const backdrop=chosen==='Backdrops';
 shop.querySelector('.wc-shop-tabs').hidden=backdrop;
 shop.querySelectorAll('[data-wc-species]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.wcSpecies===chosen)));
 shop.querySelectorAll('[data-wc-shop-category]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.wcShopCategory===category)));
 grid.replaceChildren();
 for(const [cat,icon,name,desc,allowed] of items.filter(x=>backdrop?x[0]==='habitats':x[0]!=='habitats'&&(category==='all'||x[0]===category)&&(!x[4]||x[4].includes(chosen)))){
 const card=document.createElement('article');card.className='wc-shop-item';
 const art=document.createElement('div');art.className='wc-shop-art';art.textContent=icon;
 const body=document.createElement('div');body.className='wc-shop-item-body';
 const title=document.createElement('h3');title.textContent=name;
 const description=document.createElement('p');description.textContent=desc;
 const fit=document.createElement('p');fit.className='wc-shop-eligibility';fit.textContent=backdrop?'✦ All creatures':'✦ '+eligibility(allowed);
 const status=document.createElement('span');status.className='wc-shop-coming';status.textContent='🔒 Coming Soon';
 body.append(title,description,fit,status);card.append(art,body);grid.append(card);
 }
}
const tokens=document.getElementById('tokensText');
function showBalance(){
 document.getElementById('wcShopTokens').textContent=tokens?.textContent?.trim()||'0';
 document.getElementById('wc180ShopLabel').textContent=document.body.dataset.wcSolo==='true'?'Tokens':'Shared Tokens';
}
if(tokens)new MutationObserver(()=>{if(!shop.hidden)showBalance();}).observe(tokens,{childList:true,characterData:true,subtree:true});
open.onclick=()=>{
 original.clear();for(const el of children){if(el!==shop){original.set(el,el.hidden);el.hidden=true}}
 showBalance();
 const current=document.getElementById('speciesDisplay')?.textContent||'';
 chosen=species.find(x=>current.toLowerCase().includes(x.toLowerCase()))||'Cat';category='all';show();shop.hidden=false;shop.scrollIntoView({block:'start'});back.focus()
};
back.addEventListener('click',close);
shop.querySelectorAll('[data-wc-species]').forEach(btn=>btn.addEventListener('click',()=>{chosen=btn.dataset.wcSpecies;category='all';show()}));
shop.querySelectorAll('[data-wc-shop-category]').forEach(btn=>btn.addEventListener('click',()=>{category=btn.dataset.wcShopCategory;show()}))
};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init()})();