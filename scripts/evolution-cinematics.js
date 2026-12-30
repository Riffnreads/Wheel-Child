// Presents an already-earned transition. Its callers own all progression and persistence.
(() => {
  'use strict';
  const assets = './assets/EvolutionEffects/';
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const bound = (n, lower = 0, upper = 1) => Math.min(upper,Math.max(lower,n));
  const ramp = (t,from,to) => bound((t-from)/(to-from));
  const ease = t => t*t*(3-2*t);
  const wave = (t,from,peak,end) => ease(ramp(t,from,peak))*(1-ease(ramp(t,peak,end)));
  const mix = (a,b,t) => a+(b-a)*t;
  const tau = Math.PI*2;
  const json = async path => {
    const response = await fetch(path);
    if (!response.ok) throw Error('Evolution assets are unavailable.');
    return response.json();
  };
  const manifest = json(assets+'manifest.json').catch(() => null);
  const overrides = json(assets+'Mythic/mythic-finale-overrides.json').then(data=>new Map(data.overrides.map(item=>[item.transitionId,item]))).catch(()=>new Map());
  const localArt = path => typeof path === 'string' && /^assets\/[\w/ .-]+\.png$/i.test(path) && !path.includes('..');
  const decode = async path => {
    if (!localArt(path)) throw Error('Evolution artwork is unavailable.');
    const image = new Image();
    const frame=window.wcStory?.fromSource(path);
    image.src = frame&&await window.wcStory.warm(frame[0]) ? window.wcStory.root+frame[0] : './'+path;
    await image.decode();
    return image;
  };
  const source = (species,stage) => window.WheelChildCostumeFrames?.(species,stage)?.idle
    || (window.WheelChildPoseArt?.idle(species,stage)
      || window.wcBuddyPreviewBaseArt?.(species,stage-1))?.replace(/^\.\//,'');
  const set = (node,styles) => Object.assign(node.style,styles);
  const element = (tag,className) => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };

  function texture(ctx,image,x,y,width,height,opacity,rotate=0) {
    if (!image || opacity<=0) return;
    ctx.save();
    ctx.globalAlpha=bound(opacity);
    ctx.translate(x,y);
    ctx.rotate(rotate);
    ctx.drawImage(image,-width/2,-height/2,width,height);
    ctx.restore();
  }

  function oval(ctx,x,y,width,height,opacity,color) {
    if (opacity<=0) return;
    ctx.save();
    ctx.globalAlpha=bound(opacity);
    ctx.lineWidth=1.5;
    ctx.strokeStyle=color;
    ctx.beginPath();
    ctx.ellipse(x,y,width,height,0,0,tau);
    ctx.stroke();
    ctx.restore();
  }

  const behavior = {
    water:     {turn:1.12, lift:1, pull:.86, shape:'drop', title:'Tidal Gates'},
    moonthread:{turn:-1.4, lift:.55, pull:1, shape:'thread', title:'Moonthread Crown'},
    frost:     {turn:.75, lift:.8, pull:1.05, shape:'shard', title:'Moon of Ice'},
    lightning: {turn:-.8, lift:1.15, pull:1, shape:'bolt', title:'Thunderwing'},
    fire:      {turn:1.3, lift:1.24, pull:.88, shape:'ember', title:'Crimson Inferno'},
    feathers:  {turn:.7, lift:1.42, pull:1.1, shape:'feather', title:'Wings of Rebirth'},
    maelstrom: {turn:-1.68, lift:.88, pull:1.2, shape:'bubble', title:'Primordial Maelstrom'},
    earth:     {turn:.42, lift:.7, pull:.85, shape:'rock', title:'Worldquake'}
  };

  function makeParticles(count) {
    // Fixed distribution gives repeatable motion and keeps each particle independent.
    return Array.from({length:count},(_,i)=>({
      angle:i*2.39996, depth:.4+(i*13%23)/30, phase:(i*7%19)/105,
      size:1.2+(i*11%13)*.27, rate:.78+(i*5%11)/25
    }));
  }

  function particle(ctx,x,y,size,angle,opacity,color,shape) {
    if (opacity<=0) return;
    ctx.save();
    ctx.globalAlpha=bound(opacity);
    ctx.strokeStyle=ctx.fillStyle=color;
    ctx.translate(x,y);
    ctx.rotate(angle);
    ctx.beginPath();
    if (shape==='bubble') {
      ctx.arc(0,0,size*1.25,0,tau);
      ctx.stroke();
    } else if (shape==='thread' || shape==='bolt') {
      ctx.moveTo(-size*2,-size);
      if (shape==='thread')ctx.quadraticCurveTo(size*3,-size*2,size,size*2);
      else { ctx.lineTo(0,-size*.2);ctx.lineTo(-size*.6,size*.2);ctx.lineTo(size*1.6,size*1.55); }
      ctx.stroke();
    } else if (shape==='shard' || shape==='rock') {
      ctx.moveTo(0,-size*1.9);
      ctx.lineTo(size*1.1,-size*.1);
      ctx.lineTo(size*.4,size*1.5);
      ctx.lineTo(-size*.85,size*.45);
      ctx.fill();
    } else {
      ctx.ellipse(0,0,shape==='ember'?size*.55:size*.68,size*(shape==='feather'?2.1:1.35),0,0,tau);
      ctx.fill();
    }
    ctx.restore();
  }

  function scatter(frame,particles,style,color,releaseAt) {
    const {front,x,y,ground,unit,p}=frame;
    for(const item of particles){
      const gather=ease(ramp(p,.08+item.phase,.46));
      const release=ease(ramp(p,releaseAt+item.phase,.85+item.phase));
      const expansion=mix(1.2,.19,gather)+release*1.89*style.pull;
      const angle=item.angle+style.turn*(gather*item.rate+release*.6);
      const radius=item.depth*unit*.57*expansion;
      const px=x+Math.cos(angle)*radius;
      const py=mix(ground,y,.24+gather*.57)+Math.sin(angle)*radius*.62
        -style.lift*release*item.depth*unit*.3;
      const opacity=wave(p,.08+item.phase,.37+item.phase,.89+item.phase)*.88;
      particle(front,px,py,item.size,angle,opacity,color,style.shape);
    }
  }

  function splitFinale(ctx,image,x,y,size,p,opacity) {
    for (const side of [-1,1]) {
      ctx.save();
      const shift=side*ease(ramp(p,.41,.71))*size*.24;
      ctx.beginPath();
      ctx.rect(x+shift+(side<0?-size:0),y-size,size,size*2);
      ctx.clip();
      texture(ctx,image,x+shift,y,size,size,opacity,side*ease(ramp(p,.42,.8))*.12);
      ctx.restore();
    }
  }

  function standard(frame,spec,theme,timing,images,particles) {
    const {back,front,x,y,ground,unit,p,elapsed}=frame;
    const style=behavior[theme.motionPreset];
    const color=theme.particleColor;
    const strength=spec.intensity;
    const gather=wave(p,timing.gatherStart,timing.concealStart,timing.newFormVisible);
    const release=wave(p,timing.reveal,timing.newFormVisible,.82);
    const signature=wave(p,timing.finaleStart,.48,.93);
    const lift=ease(ramp(p,timing.gatherStart,timing.concealStart));
    const scale=unit*(.34+lift*(.43+strength*.18));
    if (images.finale) {
      const size=unit*(.67+strength*.37+lift*.15);
      if (['water','fire','feathers','earth'].includes(theme.motionPreset)) {
        splitFinale(back,images.finale,x,y,size,p,signature*.9);
      } else {
        texture(back,images.finale,x,y,size,size,signature*.88,style.turn*elapsed*.05);
      }
    }
    texture(front,images.gather,x,mix(ground,y,lift),scale,scale,gather*.93,style.turn*elapsed*.21);
    const spread=unit*(.53+ease(ramp(p,timing.reveal,.79))*(.7+strength*.22));
    texture(front,images.release,x,y,spread,spread,release*.91,-style.turn*elapsed*.095);
    scatter(frame,particles,style,color,timing.reveal);
    const rings=spec.final?3:1;
    for (let i=0;i<rings;i++){
      const spread=ramp(p,timing.reveal+i*.04,.87+i*.035);
      const opacity=wave(spread,0,.18,1)*.62;
      oval(front,x,ground,unit*(.12+spread*.48),unit*(.017+spread*.094),opacity,color);
    }
    return {
      shade:wave(p,.04,.37,.83)*(.36+strength*.24),
      spriteOpacity:p<timing.reveal?1-wave(p,.28,.44,.54)*.54:mix(.56,1,ease(ramp(p,timing.reveal,timing.newFormVisible))),
      titleAt:timing.titleStart
    };
  }

  function abyssal(frame,spec,theme,images,particles) {
    const {back,front,x,ground,unit,h,elapsed:t}=frame;
    const k=images.timeline;
    const descent=ease(ramp(t,k.descentBegins,k.oldHidden));
    const ascent=ease(ramp(t,k.ascentBegins,6.7));
    const rift=wave(t,k.riftBegins,2.8,8.05);
    const up=wave(t,k.upwellingBegins,k.surfaceRipples,8);
    const emerging=t>=k.ascentBegins;
    const offset=emerging?unit*.40*(1-ascent):unit*.37*descent;
    const clip=t>=k.descentBegins && t<6.82
      ? Math.max(0,h-ground+offset)* (emerging?1-ease(ramp(t,6.36,6.82)):1) : 0;
    texture(back,images.floorRift,x,ground,unit*(.45+.69*rift),unit*(.14+.12*rift),rift*.97);
    texture(back,images.upwellingCurrent,x,ground-unit*(.12+.31*ascent),unit*.56,unit*(.32+.68*ascent),up*.91);
    texture(front,images.upwellingCurrent,x+unit*.12,ground-unit*.18,unit*.34,unit*(.25+.61*ascent),up*.42,.08);
    // The foreground edge holds the clip at the floor while the old or new form crosses it.
    oval(front,x,ground,unit*(.23+.13*rift),unit*.035,rift*.79,theme.particleColor);
    for(const item of particles){
      const phase=(t*item.rate*.38+item.phase*6)%1;
      const inward=t<k.upwellingBegins;
      const signed=inward?1-phase:phase;
      const radius=unit*item.depth*(.06+signed*.48);
      const px=x+Math.cos(item.angle+phase*2)*radius;
      const py=ground-unit*(signed*.39+item.depth*.04);
      particle(front,px,py,item.size,0,Math.max(rift*.53,up*.8)*Math.sin(phase*Math.PI),theme.particleColor,'bubble');
    }
    for (let i=0;i<3;i++){
      const travel=ramp(t,k.surfaceRipples+i*.25,8.15+i*.14);
      oval(front,x,ground-unit*travel*.042,unit*(.15+.46*travel),unit*(.027+.064*travel),
        wave(travel,0,.18,1)*.75,theme.particleColor);
    }
    return {shade:wave(t,0,3.75,8.75)*.73,spriteOpacity:t<k.oldHidden||emerging?1:0,
      offset,scale:emerging?mix(.88,1,ascent):1+.055*ease(ramp(t,0,1.5))-.2*descent,
      clip,titleAt:k.title/spec.durationSeconds,subtitle:'Mythic Evolution · Awakened from the Abyss'};
  }

  function fracture(ctx,x,ground,unit,fraction,color) {
    if (!fraction)return;
    ctx.save();
    ctx.globalAlpha=fraction*.82;
    ctx.strokeStyle=color;
    ctx.lineWidth=1.65;
    for(let i=0;i<6;i++){
      const angle=(i+.31)*Math.PI/3;
      ctx.beginPath();ctx.moveTo(x,ground);
      for(let step=1;step<6;step++){
        const r=step*.091*unit*fraction;
        const branch=angle+(step%2?.18:-.13);
        ctx.lineTo(x+Math.cos(branch)*r,ground+Math.sin(branch)*r*.29);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function jolt(t,at,strength) {
    const phase=ramp(t,at,at+.40);
    return phase>0&&phase<1?Math.sin(phase*tau*2.1)*strength*(1-phase)**2:0;
  }

  function erupt(frame,spec,theme,images,particles) {
    const {back,front,x,ground,unit,h,elapsed:t}=frame;
    const k=images.timeline;
    const sinking=ease(ramp(t,k.fractureBegins,k.oldOccluded));
    const rising=ease(ramp(t,k.eruptionBegins,5.72));
    const landing=ease(ramp(t,5.72,k.landing));
    const emerging=t>=k.eruptionBegins;
    const offset=emerging?mix(unit*.39,-unit*.075,rising)+unit*.075*landing:unit*.28*sinking;
    const clip=t>=k.fractureBegins&&t<k.landing?Math.max(0,h-ground+offset)*(emerging?1-landing:1):0;
    const floor=wave(t,k.fractureBegins,k.landing,8.4);
    const lateral=jolt(t,k.fractureBegins,Math.min(9,unit*.029))+jolt(t,k.landing,Math.min(12,unit*.04));
    const vertical=jolt(t,k.fractureBegins+.027,Math.min(5,unit*.018))+jolt(t,k.landing+.025,Math.min(7,unit*.023));
    for(const ctx of [back,front]){ctx.save();ctx.translate(lateral,vertical);}
    texture(back,images.fracturedFloor,x,ground,unit*(.64+.62*floor),unit*.26,floor*.98);
    fracture(front,x,ground,unit,floor,theme.particleColor);
    for(let i=0;i<8;i++){
      const side=i%2?-1:1, delay=(i%4)*.17;
      const lift=ease(ramp(t,k.stonesRise+delay,4.45));
      const fly=ramp(t,k.eruptionBegins+delay,7.26+delay);
      const height=.12+((i*7)%11)*.026;
      const px=x+unit*(side*(.08+(i%4)*.085)+side*fly*.41);
      const py=ground-unit*(lift*height+fly*.26-fly*fly*.60);
      const size=unit*(i<2?.25:.08+(i%3)*.036);
      texture(i<2?front:back,images.risingBoulder,px,py,size,size,
        wave(t,k.stonesRise+delay,4.4,7.4+delay),side*(i*.15+lift*.2+fly*1.65));
    }
    const dusty={...frame,y:ground-unit*.11,p:ramp(t,1.15,8.15)};
    scatter(dusty,particles,behavior.earth,theme.particleColor,.49);
    for(let i=0;i<3;i++){
      const travel=ramp(t,k.landing+i*.18,8+i*.15);
      oval(front,x,ground,unit*(.13+travel*.49),unit*(.024+travel*.105),
        wave(travel,0,.15,1)*.86,theme.particleColor);
    }
    for(const ctx of [front,back])ctx.restore();
    return {shade:wave(t,0,4.25,8.3)*.63,spriteOpacity:t<k.oldOccluded||emerging?1:0,
      offset,clip,joltX:lateral,joltY:vertical,scale:1+.045*wave(t,0,4.21,7.8),
      titleAt:k.title/spec.durationSeconds,subtitle:'Mythic Evolution · The Earth Awakens'};
  }

  function play(scene, {species,from,to,current=()=>true}, reveal, complete=()=>{}) {
    if (active?.current()) return;
    if (active) active.finish(false);
    if (!scene || !current()) {
      if (current()) reveal();
      complete();
      return;
    }
    const holder=scene.querySelector('#petPlaceholder');
    const image=()=>holder?.querySelector('img');
    const skip=element('button','wc-evolution-skip small-btn');
    skip.type='button';
    skip.dataset.wcEvolutionSkip='';
    skip.textContent='Skip animation';
    const back=element('canvas','wc-evolution-back');
    const front=element('canvas','wc-evolution-front');
    const title=element('div','wc-evolution-title');
    const name=element('strong','wc-evolution-name');
    const subtitle=element('span','wc-evolution-subtitle');
    const live=element('span','wc-evolution-live');
    live.setAttribute('aria-live','polite');
    title.append(name,subtitle,live);
    for (const canvas of [back,front]) canvas.setAttribute('aria-hidden','true');

    let stopped=false, revealed=false, simplified=false, timer, raf, oldStageStyle;
    const session={scene,finish,current};
    active=session;
    function unveil() {
      if (revealed || !current()) return;
      revealed=true;
      reveal();
    }
    function finish(show=true) {
      if (stopped) return;
      stopped=true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      if (show) unveil();
      for (const node of [skip,back,front,title]) node.remove();
      if (scene.dataset.wcEvolutionRunning) {
        delete scene.dataset.wcEvolutionRunning;
        delete scene.dataset.wcEvolutionPhase;
        delete scene.dataset.wcEvolutionPreset;
        delete scene.dataset.wcEvolutionTransition;
        for (const [key,previous] of oldStageStyle) {
          if (previous)scene.style.setProperty(key,previous);
          else scene.style.removeProperty(key);
        }
        document.dispatchEvent(new Event('wc:evolution-presentation'));
      }
      if (active===session)active=null;
      complete();
    }
    function visible() { return scene.isConnected && !scene.closest('[hidden]') && !document.hidden; }
    function fallback(spec) {
      if (simplified)return;
      simplified=true;
      if (!current()||!visible()||!holder) return finish();
      if (spec) {
        title.dataset.reduced='true';
        name.textContent=spec.toName;
        subtitle.textContent='Evolution revealed';
        scene.append(title);
      }
      unveil();
      timer=setTimeout(finish, spec ? 520 : 0);
    }
    timer=setTimeout(()=>finish(),1100);
    (async()=>{
      const config=await manifest;
      if (stopped)return;
      const spec=config?.transitions.find(item=>item.species===species&&item.fromStage===from+1&&item.toStage===to+1);
      if (!spec || !current() || !visible()) return finish();
      if (motion.matches) {
        clearTimeout(timer);
        fallback(spec);
        return;
      }
      const theme=config.speciesEffects[species];
      clearTimeout(timer);
      let expired=false;
      timer=setTimeout(()=>{expired=true;if(!stopped)fallback(spec);},1100);
      const images=await prepare(spec,theme,source(species,from+1),source(species,to+1));
      if (stopped||expired)return;
      if (!current()||!visible()||motion.matches) return finish();
      clearTimeout(timer);
      const b=back.getContext('2d'),f=front.getContext('2d');
      if (!b||!f)return fallback(spec);
      const rect=scene.getBoundingClientRect();
      const sprite=image()?.getBoundingClientRect() || rect;
      if (!rect.width||!rect.height)return finish();
      const px=bound((sprite.left+sprite.width/2-rect.left)/rect.width,.19,.81);
      const py=bound((sprite.top+sprite.height*.48-rect.top)/rect.height,.27,.68);
      const anchor=window.wcStory?.footprint(image())?.[2]??1;
      const foot=bound((sprite.top+sprite.height*anchor-rect.top)/rect.height,.58,.91);
      const particles=makeParticles(Math.min(spec.particleLimit,config.runtime.maxParticleLimit));
      const properties=['--wc-evo-shade','--wc-evo-sprite-opacity','--wc-evo-sprite-y','--wc-evo-sprite-scale','--wc-evo-sprite-clip','--wc-evo-jolt-x','--wc-evo-jolt-y'];
      oldStageStyle=properties.map(key=>[key,scene.style.getPropertyValue(key)]);
      skip.addEventListener('click',()=>finish());
      scene.append(back,front,title,skip);
      scene.dataset.wcEvolutionRunning='true';
      scene.dataset.wcEvolutionTransition=spec.id;
      scene.dataset.wcEvolutionPreset=images.preset || theme.motionPreset;
      document.dispatchEvent(new Event('wc:evolution-presentation'));
      const start=performance.now();
      const revealAt=images.revealAt ?? config.normalizedTimeline.reveal*spec.durationSeconds;
      const draw=now=>{
        if (!current()||!visible()||motion.matches)return finish();
        const elapsed=(now-start)/1000;
        if (elapsed>=spec.durationSeconds)return finish();
        const w=scene.clientWidth,h=scene.clientHeight;
        const ratio=Math.min(devicePixelRatio,1.65);
        for (const ctx of [b,f]) {
          const width=Math.round(w*ratio),height=Math.round(h*ratio);
          if(ctx.canvas.width!==width||ctx.canvas.height!==height){
            ctx.canvas.width=width;ctx.canvas.height=height;
          }
          ctx.setTransform(ratio,0,0,ratio,0,0);
          ctx.clearRect(0,0,w,h);
        }
        const p=bound(elapsed/spec.durationSeconds);
        if (elapsed>=revealAt)unveil();
        const frame={back:b,front:f,x:w*px,y:h*py,ground:h*foot,unit:Math.min(w,h*1.22),w,h,p,elapsed};
        const fx=images.draw?images.draw(frame,spec,theme,images,particles)
          :standard(frame,spec,theme,config.normalizedTimeline,images,particles);
        scene.dataset.wcEvolutionPhase=revealed?'revealed':p<config.normalizedTimeline.gatherStart?'anticipate':'gather';
        const values=[fx.shade,fx.spriteOpacity,(fx.offset||0)+'px',fx.scale??1,fx.clip?fx.clip+'px':'0px',
          (fx.joltX||0)+'px',(fx.joltY||0)+'px'];
        properties.forEach((key,i)=>scene.style.setProperty(key,values[i]));
        if (revealed && p>=(fx.titleAt??config.normalizedTimeline.titleStart) && !name.textContent) {
          name.textContent=spec.toName;
          subtitle.textContent=fx.subtitle || (spec.final?'Evolution · '+behavior[theme.motionPreset].title:'Evolution revealed');
          live.textContent=spec.toName;
          title.classList.add('wc-evolution-title-visible');
        }
        raf=requestAnimationFrame(draw);
      };
      raf=requestAnimationFrame(draw);
    })().catch(async()=>{
      if(stopped)return;
      clearTimeout(timer);
      const config=await manifest;
      if(!stopped)fallback(config?.transitions.find(item=>item.species===species&&item.toStage===to+1));
    });
    return ()=>finish(false);
  }

  async function prepare(spec,theme,oldArt,newArt) {
    const override=(await overrides).get(spec.id);
    if (override && ['abyssal-descent-ascension','worldquake-eruption'].includes(override.preset)) {
      const submerged=override.preset==='abyssal-descent-ascension';
      const keys=submerged?['floorRift','upwellingCurrent']:['fracturedFloor','risingBoulder'];
      const [one,two]=await Promise.all([
        ...keys.map(key=>decode(override.assets[key])),oldArt?decode(oldArt):null,newArt?decode(newArt):null
      ]);
      const timeline=override.timelineSeconds;
      return {[keys[0]]:one,[keys[1]]:two,timeline,preset:override.preset,
        revealAt:submerged?timeline.ascentBegins:timeline.eruptionBegins,draw:submerged?abyssal:erupt};
    }
    const [gather,release,finale]=await Promise.all([
      decode(theme.gather),decode(theme.release),spec.signatureFinale?decode(theme.finale):null,
      oldArt?decode(oldArt):null,newArt?decode(newArt):null
    ]);
    return {gather,release,finale};
  }

  let active, local, localObserver;
  function localStage(scene,scope,target,repaint) {
    const same=state=>state?.key===scope.key&&state.species===scope.species;
    if (!same(local)||target<local.shown) {
      const previous=local;
      local={...scope,shown:target};
      previous?.cancel?.();
    }
    const state=local;
    state.target=target;
    state.repaint=repaint;
    const panel=scene?.closest('[data-panel]');
    if (!localObserver&&panel) {
      localObserver=new MutationObserver(()=>{
        if (!panel.hidden&&local?.current()&&local.target>local.shown&&!local.playing)local.repaint();
      });
      localObserver.observe(panel,{attributeFilter:['hidden']});
    }
    if (target>state.shown&&!state.playing&&scene&&!scene.closest('[hidden]')&&scope.current()) {
        const next=state.shown+1;
        const current=()=>local===state&&scope.current();
        state.playing=true;
        state.cancel=play(scene,{species:state.species,from:state.shown,to:next,current},()=>{
          if (current()) {state.shown=next;repaint();}
        },()=>{
          if (!current())return;
          state.playing=false;
          if (scene.closest('[hidden]')||document.hidden)state.shown=target;
          repaint();
        });
    }
    return state.shown;
  }

  function resetLocal() {
    const previous=local;
    local=undefined;
    previous?.cancel?.();
  }
  window.addEventListener('wc229-avatar-clear',resetLocal);
  document.getElementById('returnMenu')?.addEventListener('click',resetLocal);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)active?.finish();});
  motion.addEventListener('change',()=>{if(motion.matches)active?.finish();});
  window.WheelChildEvolution={play,localStage,running:()=>!!active,
    localShown:species=>local?.species===species&&local.current()?local.shown:undefined};
})();
