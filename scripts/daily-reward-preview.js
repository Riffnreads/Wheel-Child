// Cosmetic preview. Claims and token credits require an authoritative draw service.
(() => {
  'use strict';
  const shop = document.getElementById('wcShopScreen');
  if (!shop) return;
  const svgNs = 'http://www.w3.org/2000/svg';
  const path = angle => [100+83*Math.cos(angle),100+83*Math.sin(angle)];
  const vector = (tag,attributes) => {
    const node = document.createElementNS(svgNs,tag);
    for (const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
    return node;
  };
  const art = (src,className) => {
    const img = new Image();
    img.src='./'+src;
    img.className=className;
    img.alt='';
    return img;
  };
  async function render() {
    const response = await fetch('./assets/DailyRewards/manifest.json');
    if (!response.ok) return;
    const config = await response.json();
    const values = config.proposed.wheelSectors;
    if (values.length!==8 || values.some(amount=>!Number.isInteger(amount)))return;
    const card=document.createElement('details');
    card.className='wc-daily-wheel-card';
    const heading=document.createElement('summary');
    heading.textContent='Daily Reward Wheel';
    const stage=document.createElement('div');
    stage.className='wc-daily-wheel-stage';
    const svg=vector('svg',{viewBox:'0 0 200 200',role:'img',
      'aria-label':'Eight token sectors, clockwise: '+values.join(', ')});
    values.forEach((value,index)=>{
      const start=-Math.PI/2-Math.PI/8+index*Math.PI/4;
      const one=path(start),two=path(start+Math.PI/4);
      const middle=start+Math.PI/8;
      const [x,y]=[100+58*Math.cos(middle),100+58*Math.sin(middle)];
      svg.append(vector('path',{d:'M100,100 L'+one.join(',')+' A83,83 0 0,1 '+two.join(',')+' Z',
        fill:config.visual.wedgeColors[index],stroke:config.visual.gold,'stroke-width':'.65'}));
      const label=vector('text',{x,y,'dominant-baseline':'central','text-anchor':'middle',fill:config.visual.text});
      label.textContent=value;
      svg.append(label);
    });
    stage.append(svg,art(config.assets.rim,'wc-daily-rim'),art(config.assets.pointer,'wc-daily-pointer'),
      art(config.assets.medallion,'wc-daily-medallion'));
    const notice=document.createElement('p');
    notice.className='wc-daily-wheel-status';
    notice.append(art(config.assets.token,'wc-daily-token'),'Daily spins are unavailable.');
    const button=document.createElement('button');
    button.type='button';
    button.disabled=true;
    button.textContent='Spin';
    card.append(heading,stage,notice,button);
    shop.prepend(card);
    const top=shop.querySelector('.wc-shop-top');
    if(top)top.after(card);
  }
  render().catch(()=>{});
})();
