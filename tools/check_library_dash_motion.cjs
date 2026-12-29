// Run the real renderer with a deterministic animation-frame clock and recorded
// canvas draw calls. No DOM browser or network; actual browser/device still needed.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),child=require('node:child_process'),path=require('node:path');
const root=path.join(__dirname,'..'),base='6c4d7c5d8f417d263af965a6cd5cf776da84915e';
const artDir='assets/MiniGames/LibraryDash/';
const baseSource=name=>child.execFileSync('git',['show',base+':'+name],{cwd:root,encoding:'utf8'});
const liveSource=name=>fs.readFileSync(path.join(root,name),'utf8');
const sprites=JSON.parse(liveSource(artDir+'obstacles/obstacles-manifest.json')).sprites;
const date='2026-12-28',seed='library-dash:'+date;
class FakeDate extends Date{constructor(...args){super(...(args.length?args:[date+'T12:00:00Z']));}}
const engineFor=source=>{const c={module:{exports:{}}};vm.runInNewContext(source,c);return c.module.exports;};
const baselineEngine=engineFor(baseSource('scripts/library-dash-course.js')),candidateEngine=engineFor(liveSource('scripts/library-dash-course.js'));
const renderSource='scripts/library-dash.js';
const makeEl=()=>({hidden:false,disabled:false,dataset:{},textContent:'',handlers:{},addEventListener(type,handler){this.handlers[type]=handler;},focus(){},querySelector(){return null;}});
async function runRenderer(source,engine,narrow,w,h) {
  const nodes=new Map(),draws=[],frameTrace=[],stage=makeEl(),canvas=makeEl(),panel=makeEl(),dialog=makeEl(),controls=makeEl();
  let nextFrame,frameId=0,now=0;dialog.open=true;Object.assign(stage,{clientWidth:w,clientHeight:h});
  panel.closest=()=>dialog;panel.querySelector=()=>controls;
  for(const [id,el] of [['wcLibraryDash',panel],['wcDashStage',stage],['wcDashCanvas',canvas]])nodes.set(id,el);
  const byId=id=>{if(!nodes.has(id))nodes.set(id,makeEl());return nodes.get(id);};
  const ctx={drawImage(img,...args){if(img.src.includes('/obstacles/'))draws.push({filename:img.src.split('/').at(-1),args});},setTransform(){},fillRect(){},beginPath(){},ellipse(){},fill(){},save(){},restore(){}};
  canvas.getContext=()=>ctx;
  class Image{set src(v){this.url=v;this.width=v.includes('mobile')?941:1672;this.height=v.includes('mobile')?1672:941;}get src(){return this.url;}decode(){return Promise.resolve();}}
  const document={getElementById:byId,addEventListener(){},hidden:false};
  vm.runInNewContext(source,{document,window:{WheelChildDashCourse:engine},matchMedia:query=>({matches:query.includes('550')?narrow:false}),
    Image,fetch:async name=>({ok:true,json:async()=>JSON.parse(liveSource(name))}),devicePixelRatio:1,Date:FakeDate,Math,Map,
    requestAnimationFrame:cb=>{nextFrame=cb;return ++frameId;},cancelAnimationFrame:()=>{nextFrame=null;},ResizeObserver:class{observe(){}}
  });
  const course=engine.course(seed,sprites);
  const step=timestamp=>{now=timestamp;const callback=nextFrame;nextFrame=null;draws.length=0;callback?.(timestamp);};
  for(const [tier,track] of course.entries()){
    await byId('wcDashPlay').handlers.click();
    step(now);for(let i=0;i<2100;i+=15)step(now+15);
    assert.equal(panel.dataset.dashMode,'running');
    const start=now,moves=engine.solution(track.rows);let moveIndex=0;
    const trace=[];
    for(let time=0;time<=track.duration;time+=15){
      step(start+time);
      while(moveIndex<moves.length&&moves[moveIndex].time<=time){
        const act=moves[moveIndex++].action;
        dialog.handlers.keydown({key:{left:'ArrowLeft',right:'ArrowRight',jump:' '}[act],target:{closest:()=>null},preventDefault(){}});
      }
      trace.push({time,draws:draws.map(d=>({...d,args:d.args.slice()}))});
      assert.notEqual(panel.dataset.dashMode,'failed','actual renderer route remains traversable');
    }
    frameTrace.push({track,trace});
    while(panel.dataset.dashMode==='running'||panel.dataset.dashMode==='victory')step(now+15);
    assert.equal(panel.dataset.dashMode,tier===2?'won':'between');
  }
  return frameTrace;
}
function point(track,frame,row,prop,w,h,narrow){
  // Identify the actual draw call by original sprite, then expected projected
  // horizontal lane. Distinguish rows even if the same obstacle filename/lane repeats.
  const distance=1-(row.time-frame.time)/track.lookahead;
  const u=(distance+.5)/1.5;
  if(distance<-.5||distance>1.55)return null;
  // Read actual pixel locations back, not depth math. Select expected row based
  // on its reverse chronological draw order (the renderer paints far to near).
  const visible=track.rows.slice().reverse().filter(r=>{const d=1-(r.time-frame.time)/track.lookahead;return d>=-.5&&d<=1.55;});
  const at=visible.indexOf(row);
  if(at<0)return null;
  const ix=visible.slice(0,at).reduce((n,r)=>n+r.props.length,0)+row.props.indexOf(prop);
  const item=frame.draws[ix];
  if(!item||item.filename!==prop.filename)return null;
  const [x,y,size]=item.args;
  return {x:x+size*prop.anchorNormalized[0],y:y+size*prop.anchorNormalized[1],size};
}
(async()=>{
 for(const [width,w,h,narrow] of [[320,176,313,true],[390,262,466,true],[1280,575,323,false]]){
  const old=await runRenderer(baseSource(renderSource),baselineEngine,narrow,w,h);
  const next=await runRenderer(liveSource(renderSource),candidateEngine,narrow,w,h);
  for(let tier=0;tier<3;tier++){
    const stats=[];
    for(const group of [old[tier],next[tier]]){
      const {track,trace}=group;
      const row=track.rows[0],prop=row.props[0],end=trace.filter(f=>f.time<=row.time).at(-1);
      const early=trace.find(f=>f.time>=end.time-150);
      const a=point(track,early,row,prop,w,h,narrow),b=point(track,end,row,prop,w,h,narrow);
      assert(a&&b&&b.y>a.y);
      stats.push(b.y-a.y);
      // Next row remains independent across the first row's impact.
      const following=track.rows[1],p=following.props[0];
      let last,steps=[];
      for(const f of trace.filter(f=>Math.abs(f.time-row.time)<=150)){
        const curr=point(track,f,following,p,w,h,narrow);
        if(curr&&last){const delta=curr.y-last.y;assert(delta>=-.01);steps.push(delta);}
        last=curr;
      }
      assert(steps.length>=15);
      assert(Math.max(...steps)<Math.min(...steps)*1.5,'same next row has no position discontinuity across previous contact');
    }
    assert(stats[1]>stats[0]*1.4,'more than 40% stronger near-field displacement');
    console.log(width,'tier',tier+1,'last 150ms vertical pixels',stats.map(n=>n.toFixed(2)).join(' -> '),'gap',old[tier].track.rows[1].time-old[tier].track.rows[0].time,'->',next[tier].track.rows[1].time-next[tier].track.rows[0].time,'next row continuity PASS');
  }
 }
 console.log('PASS: exact renderer canvas draws, 3 geometries, all 3 rounds, same-next-obstacle continuity, legal routes.');
})().catch(error=>{console.error(error);process.exitCode=1;});
