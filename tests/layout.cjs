// Reconstruct SDK-shaped metadata for the disposable T: tree. This times
// ingestion, NOT the NTFS driver. The normal scanner is the correctness oracle.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const engine = '/tmp/src/dist/canopy.exe', replay = '/tmp/layout-replay.exe';
const root = '/tmp/drive', input = '/tmp/layout.bin';
const rootId = 0x5000000000005n;
const align = n => (n+7)&~7;
const disk = new Map(), dirs = [];
let next = 0x1000000000100n;

function collect(path, parent) {
  const deferred = [];
  for (const entry of fs.readdirSync(path,{withFileTypes:true})) {
    const name = entry.name, child = `${path}/${name}`;
    if (entry.isDirectory()) {
      const dir = {id:next++, names:[{name,parent}],directory:true};
      dirs.push(dir);
      deferred.push([child,dir.id]);
    } else {
      const st = fs.lstatSync(child);
      if (!disk.has(st.ino)) disk.set(st.ino,{id:next++,names:[],size:st.size,allocated:st.blocks*512});
      disk.get(st.ino).names.push({name,parent});
    }
  }
  for (const args of deferred) collect(...args);
}

// Use the real byte offsets from winioctl.h, independent of the parser's
// UTF-16 indexing. Place names, extra info and streams in different regions.
function encode(record) {
  const names = record.names.map(({name,parent},i) => {
    const text = Buffer.from(name,'utf16le');
    const n = Buffer.alloc(align(24+text.length));
    n.writeUInt32LE(i+1===record.names.length ? 0:n.length);
    n.writeUInt32LE(i===0 ? 1:0,4);
    n.writeBigUInt64LE(parent,8);
    n.writeUInt32LE(text.length,16);
    text.copy(n,24);
    return n;
  });
  const header = Buffer.alloc(104);
  header.writeUInt32LE(1);
  header.writeUInt32LE((record.directory ? 16:32) | (record.names[0].name.startsWith('.') ? 2:0),12);
  header.writeBigUInt64LE(record.id,16);
  header.writeUInt32LE(104,24);
  header.writeUInt32LE(40,32);
  header.writeUInt32LE(64,36);
  header.writeBigUInt64LE(133801632000000000n,56);
  if (record.directory) return Buffer.concat([header,...names]);
  header.writeUInt32LE(104+names.reduce((n,b)=>n+b.length,0),28);
  const stream = Buffer.alloc(64);
  stream.writeUInt32LE(2);
  if (!record.allocated) stream.writeUInt32LE(8,8);
  stream.writeBigUInt64LE(BigInt(record.allocated),16);
  stream.writeBigUInt64LE(BigInt(record.size),24);
  stream.writeUInt32LE(0x80,36);
  stream.writeUInt32LE(14,44);
  stream.write('::$DATA',48,'utf16le');
  return Buffer.concat([header,...names,stream]);
}
function fixture(records) {
  const fd = fs.openSync(input,'w');
  const block = Buffer.alloc(4*1024*1024);
  let pos=16,count=0,prev;
  function flush() {
    if (!count) return;
    const length=Buffer.alloc(4);
    length.writeUInt32LE(pos);
    block.writeUInt32LE(count,0); block.writeUInt32LE(16,4); block.writeUInt32LE(1,8);
    fs.writeSync(fd,length); fs.writeSync(fd,block,0,pos);
    pos=16; count=0;
  }
  for (const entry of records) {
    const b=encode(entry);
    if (pos+b.length>block.length) flush();
    if (count) block.writeUInt32LE(pos-prev,prev+4);
    prev=pos;
    b.copy(block,pos); pos+=b.length; count++;
  }
  flush(); fs.writeSync(fd,Buffer.alloc(4)); fs.closeSync(fd);
}
// A generated million-record hierarchy. No directory or file contents from
// a host machine are used, and generating records is outside the timed region.
function* million() {
  let number = 0x1000000000100n;
  for (let i=0;i<20000;i++) {
    let parent = rootId;
    for (let j=0;j<5;j++) {
      const id=number++;
      yield {id,names:[{parent,name:`dir-${i}-${j}`}],directory:true};
      parent=id;
    }
    for (let j=0;j<45;j++) {
      yield {id:number++,names:[{parent,name:`資料-${j}.txt`}],size:1536,allocated:4096};
    }
  }
}
async function run(exe,bulk,statsOnly=false,serial=false) {
  const proc = spawn(process.env.WINELOADER,[exe,'scan','T',...(serial?['1']:[]),...(bulk?['--layout']:[])],{stdio:['pipe','pipe','inherit'],timeout:20000});
  const done = once(proc,'close');
  const out = createInterface({input:proc.stdout});
  let stats;
  const pages = [];
  for await (const line of out) {
    const data = JSON.parse(line);
    if (data.event==='ready') {
      assert.ok(!stats); stats=data;
      if (statsOnly) proc.stdin.end(); else proc.stdin.write('0 0 1\n');
    } else if (data.event==='page') {
      pages.push(data);
      if (data.id===0) {
        assert.equal(data.items[0].name,'日本語 📂');
        proc.stdin.write(`${data.items[0].child} 0 1\n`);
      } else proc.stdin.end();
    }
  }
  assert.equal((await done)[0],0);
  if (statsOnly) return stats;
  assert.equal(pages.length,2);
  assert.equal(pages[1].items[0].name,'先頭.txt');
  assert.equal(pages[0].size,stats.bytes);
  assert.equal(pages[0].allocated,stats.allocated);
  return stats;
}
function same(got,expected) {
  for (const key of ['files','dirs','bytes','allocated','duplicates','errors','links'])
    assert.equal(got[key],expected[key],key);
}
async function main() {
  fs.mkdirSync(`${root}/dir-1/.Hidden Project`);
  fs.writeFileSync(`${root}/dir-1/.Hidden Project/.hidden file`,'');
  const {invoke} = require('./cli.cjs');
  const query = ['find','T','--prefix','.HIDDEN','--sort','logical'];
  const expected = await invoke(query);
  assert.equal(expected.matched,2);
  const normal = await run(engine,false);
  const fallback = await run(engine,true);
  assert.equal(fallback.mode,'directory');
  assert.ok(fallback.layoutError);
  assert.ok(fallback.layoutStage);
  same(fallback,normal);
  console.log('Unsupported volume switches to directory enumeration:',fallback.layoutError);
  collect(root,rootId);
  for (const reverse of [true,false]) {
    const all = reverse ? [...disk.values(),...[...dirs].reverse()] : [...dirs,...disk.values()];
    fixture(all);
    const found = await invoke([...query,'--layout'],0,replay);
    assert.equal(found.mode,'layout');
    assert.equal(found.matched,expected.matched);
    assert.deepEqual(found.items.map(x=>x.path).sort(),expected.items.map(x=>x.path).sort());
    const cli = await require('./cli.cjs').invoke([
      'report','T','--layout','--type','file','--sort','logical','--depth','all','--top','1'
    ],0,replay);
    assert.equal(cli.mode,'layout');
    assert.equal(cli.files,normal.files);
    assert.equal(cli.allocatedBytes,normal.allocated);
    assert.equal(cli.items[0].path,'T:\\日本語 📂\\先頭.txt');
    const samples = [];
    for (let i=0;i<5;i++) {
      const data=await run(replay,true);
      assert.equal(data.mode,'layout',`replay failed: ${data.layoutError}`);
      same(data,normal);
      assert.ok(data.timing.rounds > 1);
      samples.push([data.ms,data.timing.readUs,data.timing.mergeUs]);
    }
    console.log(reverse?'children first':'parents first', 'fixture bytes',fs.statSync(input).size,'[ms,readUs,parseUs]',JSON.stringify(samples));
  }
  // Truncate the end AFTER valid pages. Partial output must not survive.
  fs.truncateSync(input,fs.statSync(input).size-12);
  const partial = await run(replay,true);
  assert.equal(partial.mode,'directory');
  assert.equal(partial.layoutError,13);
  assert.equal(partial.layoutStage,'query');
  assert.ok(partial.layoutRecords>0);
  same(partial,normal);
  console.log('Win64 replay and mid-stream rollback passed');
  if (process.env.BENCH_LAYOUT) {
    fixture(million());
    const runs=[];
    for (const [i,serial] of [true,false,true,false,false,true,true,false,false,true,true,false].entries()) {
      const s=await run(replay,true,true,serial);
      assert.equal(s.mode,'layout');
      assert.equal(s.files,900000);
      assert.equal(s.dirs,100001);
      assert.equal(s.bytes,900000*1536);
      assert.equal(s.allocated,900000*4096);
      if(serial) assert.equal(s.timing.parallel,1);
      if(i>=2) runs.push({serial,ms:s.ms,...s.timing});
    }
    const median = serial => runs.filter(r=>r.serial===serial).map(r=>r.ms).sort((a,b)=>a-b)[2];
    const report={fixtureBytes:fs.statSync(input).size,serialMs:median(true),automaticMs:median(false),runs};
    console.log('1M synthetic metadata records (excludes NTFS acquisition)',JSON.stringify(report));
    fs.writeFileSync(`${process.env.ARTIFACT_DIR}/layout-replay.json`,JSON.stringify(report,null,2));
  }
}
main().catch(e=>{console.error(e); process.exit(1);});
