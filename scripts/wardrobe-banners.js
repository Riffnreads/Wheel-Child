(() => {
  'use strict';

  const catalog = window.WheelChildSharedChapter.extend(fetch('./assets/Banners/manifest.json').then(async response => {
    if (!response.ok) throw Error('Banner catalog unavailable.');
    const {bannerItems:items} = await response.json();
    if (!Array.isArray(items) || items.length !== 8 || new Set(items.map(item => item.id)).size !== 8) {
      throw Error('Invalid banner catalog.');
    }
    for (const item of items) {
      if (!/^[a-z][a-z-]+$/.test(item.id) || typeof item.displayName !== 'string' ||
          item.tokenPrice !== 150 || item.image !== 'assets/Banners/' + item.id + '.webp' ||
          item.size?.join(',') !== '880,220' || !/^#[a-f0-9]{6}$/i.test(item.textColor)) {
        throw Error('Invalid banner.');
      }
    }
    return items.map(item => ({...item,priceTokens:item.tokenPrice}));
  }).catch(() => []),'banner');

  function paint(node,item) {
    if (item) {
      node.dataset.banner = item.id;
      node.style.setProperty('--wc-banner-image','url("'+new URL(item.image,document.baseURI).href+'")');
      node.style.setProperty('--wc-banner-text',item.textColor);
    } else {
      delete node.dataset.banner;
      node.style.removeProperty('--wc-banner-image');
      node.style.removeProperty('--wc-banner-text');
    }
  }

  function init() {
    const name = document.getElementById('activeBuddyGroupName');
    const heading = name.closest('.buddy-group-heading');
    let version = 0;
    async function draw() {
      const item = document.body.dataset.wcScreen === 'game' && window.WheelChildBanner?.();
      const current = ++version;
      if (!item) return paint(heading,null);
      if (heading.dataset.banner === item.id) return;
      // Keep an unavailable image on the normal/default heading.
      paint(heading,null);
      const image = new Image();
      image.src = './'+item.image;
      try {
        await image.decode();
        if (current === version) paint(heading,item);
      } catch {}
    }
    new MutationObserver(() => { name.title = name.textContent.trim(); }).observe(name,{childList:true,subtree:true,characterData:true});
    new MutationObserver(draw).observe(document.body,{attributeFilter:['data-wc-screen']});
    document.addEventListener('wc:wardrobe-outfit',draw);
    name.title = name.textContent.trim();
    draw();
  }
  window.WheelChildBanners = {catalog,paint};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
