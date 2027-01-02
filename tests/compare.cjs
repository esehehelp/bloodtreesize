// Optional Win64 A/B run, only on the private disposable drive from wine.sh.
// Pair the same hot tree in both orders. Timings exclude Wine startup, page
// sorting and exit; the engine itself measures scan start -> roll-up complete.
const fs = require('node:fs');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const assert = require('node:assert/strict');
const root = '/tmp/drive';
const binaries = ['/tmp/baseline.exe', '/tmp/src/dist/canopy.exe'];
const median = values => {
  const sorted = [...values].sort((a,b) => a-b);
  const h = sorted.length >> 1;
  return sorted.length%2 ? sorted[h] : (sorted[h-1]+sorted[h])/2;
};

async function measure(engine, expected, width = process.env.BENCH_THREADS || 'auto', wide = false) {
  const env = {...process.env};
  if (width === 'auto') delete env.BLOOD_THREADS;
  else env.BLOOD_THREADS = width;
  const proc = spawn(process.env.WINELOADER, [binaries[engine], 'scan', 'T'], {
    env,
    stdio: ['pipe','pipe','inherit'], timeout: 45000,
  });
  const closed = once(proc,'close');
  const lines = createInterface({input:proc.stdout});
  let stats, peakKiB, firstMs, nextMs, pageStart;
  for await (const line of lines) {
    const arrived = performance.now();
    const data = JSON.parse(line);
    if (data.event === 'page') {
      if (data.id === 0) {
        const folder = data.items.find(item=>item.name === 'wide');
        assert.equal(folder.files,65536);
        pageStart = performance.now();
        proc.stdin.write(`${folder.child} 0 1\n`);
      } else {
        const elapsed = arrived - pageStart;
        assert.equal(data.items.length,256);
        data.items.forEach((row,i) => {
          assert.equal(row.size,65535-data.offset-i);
          assert.equal((parseInt(row.name,10)*40503)%65536,row.size);
        });
        if (!data.offset) {
          firstMs = elapsed;
          pageStart = performance.now();
          proc.stdin.write(`${data.id} 256 1\n`);
        } else { nextMs = elapsed; proc.stdin.end(); }
      }
      continue;
    }
    if (data.event !== 'ready') continue;
    stats = data;
    // Only the test child, not the Wine server. VmHWM is a lifetime high-water
    // mark so short-lived allocations between progress notifications count too.
    const status = fs.readFileSync(`/proc/${proc.pid}/status`,'utf8');
    peakKiB = Number(status.match(/^VmHWM:\s+(\d+)/m)?.[1] || 0);
    if (wide) proc.stdin.write('0 0 1\n');
    else proc.stdin.end();
  }
  if (wide) assert.ok(firstMs > 0 && nextMs > 0);
  const [code] = await closed;
  assert.equal(code,0);
  assert.ok(stats);
  for (const [key,value] of Object.entries(expected)) assert.equal(stats[key],value,key);
  const {files,dirs,bytes,allocated,errors,duplicates,links,denied,estimates,missingIds,cloud,recovered,workers} = stats;
  return {ms:stats.ms,peakKiB,firstMs,nextMs,timing:stats.timing,
    check:{files,dirs,bytes,allocated,errors,duplicates,links,denied,estimates,missingIds,cloud,recovered,workers}};
}

async function compare(label,expected) {
  const runs = [[],[]];
  const scan = engine => measure(engine,expected,undefined,label === 'wide');
  const reference = (await scan(0)).check;
  assert.deepEqual((await scan(1)).check,reference);
  console.log(label,'checked totals',JSON.stringify(reference));
  for (const which of [0,1,1,0,1,0,0,1]) {
    const {check,...sample} = await scan(which);
    assert.deepEqual(check,reference);
    runs[which].push(sample);
    console.log(label, which ? 'new':'old', JSON.stringify(sample));
  }
  const ms = runs.map(samples => median(samples.map(x=>x.ms)));
  const peakMiB = runs.map(samples => median(samples.map(x=>x.peakKiB))/1024);
  const firstMs = label === 'wide' ? runs.map(samples=>median(samples.map(x=>x.firstMs))) : undefined;
  const nextMs = label === 'wide' ? runs.map(samples=>median(samples.map(x=>x.nextMs))) : undefined;
  console.log(label,'median',JSON.stringify({ms,peakMiB,firstMs,nextMs,changePct:(ms[1]/ms[0]-1)*100}));
  return {label,reference,runs,ms,peakMiB,firstMs,nextMs};
}

async function main() {
  const report = [];
  const expected = {files:100203,dirs:1102,bytes:11,errors:0,duplicates:1};
  // The smoke test already created 100k mostly empty files. Add allocated
  // files and a hard link per group so identity tracking actually does work.
  const payload = new Uint8Array(1536);
  for (let i=0; i<128; i++) {
    const dir = `${root}/dir-${i}`;
    for (let j=0; j<512; j++) fs.writeFileSync(`${dir}/cache-item-${j}.dat`,payload);
    fs.linkSync(`${dir}/cache-item-0.dat`,`${dir}/linked.dat`);
    expected.files += 513;
    expected.bytes += 513*payload.length;
    expected.duplicates++;
  }
  report.push(await compare('files', expected));
  // A deep forest of small directories; mix empty and non-empty leaves.
  for (let i=0; i<2048; i++) {
    let path = `${root}/dir-${i%1100}/tree-${i}`;
    for (let depth=0; depth<8; depth++) {
      fs.mkdirSync(path);
      expected.dirs++;
      for (let j=0; j<depth%4; j++) {
        fs.writeFileSync(`${path}/test-${j}.bin`,'data');
        expected.files++; expected.bytes+=4;
      }
      path += `/サブフォルダー-${depth}`;
    }
  }
  report.push(await compare('folders',expected));
  if (process.env.BENCH_WIDTHS) {
    const widths = process.env.BENCH_WIDTHS.split(',');
    for (const width of [...widths,...[...widths].reverse()]) {
      const {check, ...sample} = await measure(1,expected,width);
      const {workers,...counts} = check;
      const {workers:_,...reference} = report[1].reference;
      assert.deepEqual(counts,reference);
      console.log('workers',width,workers,JSON.stringify(sample));
      report.push({width,workers,...sample});
    }
  }
  // A wide directory with 65,536 distinct logical lengths in permuted order.
  // Page latency is pipe round-trip time, measured separately from scanning.
  fs.mkdirSync(`${root}/wide`);
  expected.dirs++;
  for (let i=0; i<65536; ++i) {
    const size = (i*40503)%65536;
    const fd = fs.openSync(`${root}/wide/${i}.dat`, 'wx');
    try { fs.ftruncateSync(fd,size); } finally { fs.closeSync(fd); }
    expected.bytes += size;
    expected.files++;
  }
  report.push(await compare('wide',expected));
  fs.writeFileSync(`${process.env.ARTIFACT_DIR}/comparison.json`,JSON.stringify(report,null,2));
}
main().catch(e=>{console.error(e); process.exit(1);});
