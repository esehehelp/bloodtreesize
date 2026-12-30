// Optional A/B benchmark: each invocation uses the same private Wine volume.
const fs = require('node:fs');
const {spawnSync} = require('node:child_process');
const assert = require('node:assert/strict');
const root = '/tmp/drive';
const old = '/tmp/baseline.exe', current = '/tmp/src/dist/canopy.exe';
const dirs = 16000;
for (let i = 0; i < dirs; i++) {
  const parent = root+'/dir-'+(i%1100)+'/Build '+i;
  fs.mkdirSync(parent);
  for (let j = 0; j < 6; j++) fs.writeFileSync(`${parent}/test-${j}.bin`, 'test');
}
function measure(engine) {
  const result = spawnSync(process.env.WINELOADER, [engine, 'scan', 'T'], {input:'',encoding:'utf8',timeout:35000});
  if (result.status !== 0) throw Error(result.stderr);
  const stats = JSON.parse(result.stdout.trim().split('\n').at(-1));
  assert.equal(stats.files, 100203 + dirs*6);
  assert.equal(stats.errors,0);
  console.log(engine,stats.files, stats.dirs, stats.ms, 'ms');
  return stats.ms;
}
for (const exe of [old,current,current,old,old,current,current,old]) measure(exe);
