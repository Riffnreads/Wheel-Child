(() => {
  const products = {
    'buddy-twin-flame-banner': {type:'banner',tokens:150,style:{textColor:'#fff0ce'}},
    'buddy-shared-chapter-crest': {type:'icon',tokens:75},
    'buddy-bonded-stars-aura': {type:'aura',tokens:150,style:{
      textureAnchor:{x:.5,y:.8046875}, motion:{
        preset:'stars',loopSeconds:7,particleColor:'#e8bf76',particleLimit:6,
        pulseScale:[.985,1.025],opacity:[.77,1]
      }
    }},
    'buddy-high-five-emote': {type:'emote',tokens:100,style:{
      tier:'basic',animation:{preset:'celebration',durationMs:1700,accentColor:'#e8bf76',particleBudget:5}
    }}
  };
  const catalog = fetch('./assets/BuddyExclusives/manifest.json').then(async response => {
    if (!response.ok) return [];
    const {items} = await response.json();
    if (!Array.isArray(items) || items.length !== Object.keys(products).length
      || new Set(items.map(item=>item.id)).size !== items.length) return [];
    return items.map(({id,type,name,tokens,asset}) => {
      if (!Object.hasOwn(products,id) || typeof name !== 'string'
        || products[id].type !== type || products[id].tokens !== tokens
        || asset !== 'assets/BuddyExclusives/'+id.slice(6)+'.png') throw Error('Invalid Shared Chapter catalog.');
      return {id,type,name,displayName:name,image:asset,texture:asset,priceTokens:tokens,
        buddyExclusive:true,...products[id].style};
    });
  }).catch(()=>[]);
  window.WheelChildSharedChapter = {
    catalog,
    exclusive: id => Object.hasOwn(products,id),
    extend: async (base,type) => [...await base,...(await catalog).filter(item=>item.type===type)]
  };
})();
