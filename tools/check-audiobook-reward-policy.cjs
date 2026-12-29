/*
 * Executable policy specification. The application deliberately does not import this
 * file. The timestamp inputs represent trusted server timestamps in the future rules.
 */
const assert = require('node:assert/strict');

function lengthRewards({pages, referenceMinutes}) {
  if (Number.isSafeInteger(pages) && pages > 0) {
    const xp = pages < 100 ? 25 : pages < 200 ? 75 : pages < 400 ? 150
      : pages < 600 ? 200 : pages < 800 ? 250 : 300;
    const units = pages <= 250 ? 1 : pages < 600 ? 2 : pages < 800 ? 3 : 4;
    return {xp, units};
  }
  if (pages != null || !Number.isSafeInteger(referenceMinutes) ||
      referenceMinutes <= 0 || referenceMinutes > 60000) {
    throw Error('A fixed, valid reference length is required.');
  }
  const xp = referenceMinutes < 180 ? 25 : referenceMinutes < 360 ? 75
    : referenceMinutes < 720 ? 150 : referenceMinutes < 1080 ? 200
    : referenceMinutes < 1440 ? 250 : 300;
  const units = referenceMinutes <= 450 ? 1 : referenceMinutes < 1080 ? 2
    : referenceMinutes < 1440 ? 3 : 4;
  return {xp, units};
}

function quote(checkpoint, update, serverNow, book) {
  const {clockStart, startingSeconds, editionSeconds, settledQuarters, finished} = checkpoint;
  const {action, positionSeconds, expectedRevision} = update;
  if (expectedRevision !== checkpoint.revision) throw Error('Stale revision.');
  if (action === 'duration' || action === 'format' || action === 'initial') {
    return {xp:0, evolution:0, checkpoint};
  }
  if (!['position','finish'].includes(action) || !Number.isSafeInteger(editionSeconds) ||
      editionSeconds <= 0 || editionSeconds > 3600000 ||
      !Number.isSafeInteger(positionSeconds) || positionSeconds < 0 || positionSeconds > editionSeconds ||
      !Number.isSafeInteger(startingSeconds) || startingSeconds < 0 || startingSeconds > editionSeconds ||
      !Number.isSafeInteger(settledQuarters) || settledQuarters < 0 || settledQuarters > 4 ||
      !Number.isSafeInteger(clockStart) || !Number.isSafeInteger(serverNow) || serverNow < clockStart) {
    throw Error('Invalid listening checkpoint.');
  }
  if (finished) throw Error('Completion was already settled.');
  if (action === 'finish' && positionSeconds !== editionSeconds)
    throw Error('Listen to the end before finishing.');
  const next = {...checkpoint, revision:checkpoint.revision + 1};
  if (startingSeconds * 4 > editionSeconds * 3) return {xp:0, evolution:0, checkpoint:next};

  const elapsed = Math.floor((serverNow - clockStart) / 1000);
  if (positionSeconds - startingSeconds > elapsed * 3) throw Error('Ahead of 3× pace.');
  if (action === 'finish' && elapsed < Math.max(60, Math.ceil((editionSeconds - startingSeconds) / 3))) {
    throw Error('The minimum completion time has not passed.');
  }
  const startingQuarters = Math.floor(4 * startingSeconds / editionSeconds);
  const alreadySettled = Math.max(startingQuarters, settledQuarters);
  next.settledQuarters = Math.max(alreadySettled, Math.floor(4 * positionSeconds / editionSeconds));
  const quarterXP = 25 * (next.settledQuarters - alreadySettled);
  if (action !== 'finish') return {xp:quarterXP, evolution:0, checkpoint:next};
  const length = lengthRewards(book);
  next.finished = true;
  return {xp:quarterXP + length.xp, evolution:book.evolutionSettled ? 0 : length.units, checkpoint:next};
}

const base={clockStart:10000,startingSeconds:0,editionSeconds:3600,settledQuarters:0,revision:1,finished:false};
const known={pages:251,evolutionSettled:false};
const onlyAudio={referenceMinutes:450,evolutionSettled:false};
const apply=(checkpoint,action,positionSeconds,elapsed,book=known)=>quote(checkpoint,
  {action,positionSeconds,expectedRevision:checkpoint.revision},base.clockStart+elapsed*1000,book);

assert.throws(()=>apply(base,'position',900,299), /3×/);
const quarter=apply(base,'position',900,300);
assert.equal(quarter.xp,25);
assert.equal(apply(base,'position',900,900).xp,25);
assert.equal(apply(quarter.checkpoint,'position',800,400).xp,0);
assert.equal(apply(quarter.checkpoint,'position',900,400).xp,0);
for(const event of ['duration','format','initial']) {
  const result=apply(quarter.checkpoint,event,1800,1000);
  assert.equal(result.xp,0);
  assert.equal(result.checkpoint,quarter.checkpoint);
}
assert.throws(()=>quote(quarter.checkpoint,{action:'position',positionSeconds:1800,expectedRevision:1},
  base.clockStart+600000,known), /Stale revision/);
assert.throws(()=>apply(base,'position',3601,1200), /Invalid/);
assert.throws(()=>apply(base,'finish',3599,1200), /end/);
assert.throws(()=>apply(base,'finish',3600,1199), /3×/);
const complete=apply(quarter.checkpoint,'finish',3600,1200);
assert.equal(complete.xp,225);
assert.equal(complete.evolution,2);
assert.throws(()=>apply(complete.checkpoint,'finish',3600,1300), /already settled/);
assert.equal(apply(quarter.checkpoint,'finish',3600,1200,{...known,evolutionSettled:true}).evolution,0);
assert.equal(apply(quarter.checkpoint,'finish',3600,1200,onlyAudio).evolution,1);
assert.equal(apply({...base,startingSeconds:2701},'finish',3600,1200).xp,0);
assert.equal(apply({...base,startingSeconds:2700},'finish',3600,300).xp,175);
assert.throws(()=>apply({...base,editionSeconds:120},'finish',120,40), /minimum/);
assert.equal(apply({...base,editionSeconds:120},'finish',120,60).xp,250);
assert.deepEqual([179,180,360,720,1080,1440].map(referenceMinutes=>lengthRewards({referenceMinutes}).xp),
  [25,75,150,200,250,300]);
assert.deepEqual([450,451,1080,1440].map(referenceMinutes=>lengthRewards({referenceMinutes}).units),[1,2,3,4]);
assert.deepEqual(lengthRewards({pages:99,referenceMinutes:2000}),{xp:25,units:1});
assert.throws(()=>lengthRewards({referenceMinutes:null}),/reference length/);
console.log('PASS 3× pace boundaries, enrollment baseline, 25 XP quarters, completion minimum, immutable correction/format inputs, known length tiers, proposed duration tiers, duplicate completion and shared evolution guard.');
