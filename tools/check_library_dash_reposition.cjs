// Stress every row as a jump, allow time to land and react before two lane changes.
const assert = require('node:assert/strict');
const engine = require('../scripts/library-dash-course.js');
const sprites = require('../assets/MiniGames/LibraryDash/obstacles/obstacles-manifest.json').sprites;
const stats = Array.from({length:3}, () => ({minGap:Infinity,minCueLead:Infinity,minLaneMargin:Infinity,minLandBeforeLane:Infinity,twoSteps:0}));
for (let n=0; n<1000; n++) for (const [tier,track] of engine.course('library-dash:fixture:'+n,sprites).entries()) {
  let previous=null, lane=1, lastJump=-Infinity, commands=[];
  for (const row of track.rows) {
    const free=[0,1,2].filter(l=>!row.props.some(p=>p.lane===l));
    const next=(free.length?free:row.props.filter(p=>p.category==='jumpable').map(p=>p.lane)).sort((a,b)=>Math.abs(a-lane)-Math.abs(b-lane))[0];
    const cue=Math.max(row.time-track.lookahead, previous===null?0:previous+1);
    const start=Math.max(cue+350,lastJump+900+125,previous===null?0:previous+100);
    const steps=Math.abs(next-lane);
    if(previous!==null) stats[tier].minGap=Math.min(stats[tier].minGap,row.time-previous);
    stats[tier].minCueLead=Math.min(stats[tier].minCueLead,row.time-cue);
    if(steps) {
      stats[tier].minLandBeforeLane=Math.min(stats[tier].minLandBeforeLane,start-(lastJump+900));
      stats[tier].minLaneMargin=Math.min(stats[tier].minLaneMargin,row.time-(start+340*(steps-1)+170));
      for(let i=0;i<steps;i++) commands.push({time:start+340*i,action:next<lane?'left':'right'});
      if(steps===2) stats[tier].twoSteps++;
    }
    // Jump deliberately even in clear lanes: stress recovery, not a static route.
    lastJump=row.time-370;
    commands.push({time:lastJump,action:'jump'});
    lane=next; previous=row.time;
  }
  commands.sort((a,b)=>a.time-b.time);
  for(const narrow of [false,true]) for(const jitter of [0,-45,45]){
    const run=engine.makeRun();
    const c=commands.map((cmd,i)=>({...cmd,time:cmd.time+(jitter?((i%2?1:-1)*jitter):0)})).sort((a,b)=>a.time-b.time);
    for(const {time,action} of c){
      assert(!engine.advance(run,time,track.rows,engine.sizes(narrow)),JSON.stringify({n,tier,narrow,jitter,time,action}));
      engine.input(run,action);
    }
    assert(!engine.advance(run,track.rows.at(-1).time+12,track.rows,engine.sizes(narrow)),JSON.stringify({n,tier,narrow,jitter}));
  }
}
for(const [tier,s] of stats.entries()){
  assert(s.minGap >= [2051,1801,1601][tier]);
  assert(s.minCueLead >= [1450,1400,1320][tier]);
  assert(s.minLaneMargin >= 400);
  assert(s.minLandBeforeLane >= 125);
}
console.log(JSON.stringify(stats,null,2));
console.log('PASS: 3,000 round courses, 18,000 desktop/mobile paths with 350ms cue response, 125ms after landing, two 340ms-spaced lane steps, every-row jumps and ±45ms input jitter.');
