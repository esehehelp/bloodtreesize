// Exercise the actual Windows console app, not a parser mock. Deliberately
// leave stdin open so entering the GUI protocol would fail the timeout.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');

async function invoke(args, exit = 0, exe = '/tmp/src/dist/canopy.exe', cwd = undefined) {
  const child = spawn(process.env.WINELOADER, [exe, ...args], {
    cwd,stdio:['pipe','pipe','pipe'],timeout:15000,
  });
  let stdout = '', stderr = '';
  child.stdout.setEncoding('utf8').on('data',chunk => stdout += chunk);
  child.stderr.setEncoding('utf8').on('data',chunk => stderr += chunk);
  const [code,signal] = await once(child,'close');
  assert.equal(code, exit, JSON.stringify({args,signal,stdout:stdout.slice(0,400),stderr}));
  if (exit) {
    assert.equal(stdout,'');
    const failure = JSON.parse(stderr);
    assert.equal(failure.error,exit === 2 ? 'usage':'root');
    return failure;
  }
  assert.equal(stderr,'');
  if (args[0].startsWith('--')) return stdout;
  assert.equal(stdout.trim().split('\n').length,1);
  return JSON.parse(stdout);
}

async function main() {
  assert.match(await invoke(['--help']), /report <drive or folder>/);
  assert.match(await invoke(['--version']), /^0\.7\.0/);
  const drives = await invoke(['drives']);
  assert.ok(drives.some(v=>v.letter==='T' && v.ready));
  for (const v of drives) {
    assert.equal(typeof v.volumeId,'string');
    assert.ok(v.free <= v.total);
    assert.ok(['volume','reported','caller','unknown'].includes(v.spaceScope));
  }
  const dir = '/tmp/drive/CLI 例 📁';
  const target = 'T:\\CLI 例 📁';
  fs.mkdirSync(`${dir}/sub/内側`, {recursive:true});
  fs.mkdirSync(`${dir}/empty`);
  fs.writeFileSync(`${dir}/z.txt`, 'abc');
  fs.writeFileSync(`${dir}/sub/内側/space and 日本語.txt`, 'a'.repeat(15000));
  fs.writeFileSync(`${dir}/sub/ten`, '0123456789');
  fs.linkSync(`${dir}/z.txt`, `${dir}/sub/alias`);
  const result = await invoke(['report', 't:/CLI 例 📁/']);
  assert.equal(result.schemaVersion,1);
  assert.equal(result.root,target);
  assert.equal(result.mode,'directory');
  assert.equal(result.sort,'allocated');
  assert.equal(result.files,4);
  assert.equal(result.dirs,3);
  assert.equal(result.duplicates,1);
  assert.equal(result.logicalBytes,15016);
  assert.equal(result.partial,false);
  assert.equal(result.matched,3);
  assert.equal(result.truncated,false);
  assert.equal(result.items[0].path,`${target}\\sub`);
  assert.ok(result.items.every(item=>item.depth===1));
  assert.equal(result.items.reduce((sum,v)=>sum+v.allocatedBytes,0),result.allocatedBytes);
  const top = await invoke(['report',target,'--threads','1','--depth','all','--sort','logical','--type','file','--top','2','--min-bytes','4']);
  assert.equal(top.allocatedBytes,result.allocatedBytes);
  assert.equal(top.matched,2);
  assert.equal(top.items[0].path,`${target}\\sub\\内側\\space and 日本語.txt`);
  assert.deepEqual(top.items.map(x=>[x.kind,x.logicalBytes,x.depth]),[['file',15000,3],['file',10,2]]);
  const shallow = await invoke(['report',target,'--depth','2','--type','dir','--top','1']);
  assert.equal(shallow.matched,3);
  assert.equal(shallow.truncated,true);
  assert.equal(shallow.items.length,1);
  const empty = await invoke(['report',`${target}\\empty`]);
  assert.deepEqual(empty.items,[]);
  assert.equal(empty.files,0);
  const relative = await invoke(['report','.','--top','0'],0,undefined,dir);
  assert.equal(relative.files,4);
  assert.equal(relative.logicalBytes,result.logicalBytes);
  const totals = await invoke(['report',target,'--top','0']);
  assert.deepEqual(totals.items,[]);
  assert.equal(totals.logicalBytes,15016);
  const drive = await invoke(['report','t:','--depth','all','--type','file','--top','1']);
  assert.equal(drive.root,'T:\\');
  assert.equal(drive.items[0].logicalBytes,15000);
  assert.equal(drive.items[0].path,top.items[0].path);
  assert.equal(drive.matched,drive.files);
  assert.equal(drive.truncated,true);
  const fallback = await invoke(['report','T','--layout','--top','0']);
  assert.ok(fallback.layoutError);
  assert.equal(fallback.files,drive.files);
  assert.equal(fallback.allocatedBytes,drive.allocatedBytes);
  // Empty directories and zero byte files are searchable before top-K.
  fs.mkdirSync(`${dir}/sub/内側/Ｐroject ｶﾞイド`);
  fs.writeFileSync(`${dir}/sub/内側/Project empty`, '');
  const find = (...flags) => invoke(['find',target,...flags]);
  const project = await find('--type','dir','--prefix','project ガ','--fold-width','--top','1');
  assert.equal(project.matched,1);
  assert.equal(project.items[0].path,`${target}\\sub\\内側\\Ｐroject ｶﾞイド`);
  assert.equal(project.items[0].logicalBytes,0);
  assert.equal(project.logicalBytes,result.logicalBytes);
  assert.equal(project.partial,false);
  assert.equal(project.spaceScope,result.spaceScope);
  assert.equal((await find('--prefix','project','--type','dir')).matched,0);
  assert.equal((await find('--contains','内側')).matched,1);
  assert.equal((await find('--prefix','project','--depth','2')).matched,0);
  assert.equal((await find('--exact','Project empty','--type','file')).matched,1);
  assert.equal((await find('--exact','PROJECT EMPTY','--case-sensitive')).matched,0);
  const regex = await find('--regex','^(space .*|z)\\.TXT$','--top','1','--sort','logical');
  assert.equal(regex.matched,2);
  assert.equal(regex.truncated,true);
  assert.equal(regex.items[0].path,top.items[0].path);
  const counted = await find('--contains','roject','--top','0');
  assert.equal(counted.matched,2);
  assert.equal(counted.truncated,true);
  assert.deepEqual(counted.items,[]);
  for (let n=0; n<40; n++) {
    fs.mkdirSync(`${dir}/other ${n}`);
    fs.writeFileSync(`${dir}/other ${n}/data`, 'x'.repeat(512));
  }
  const small = await find('--prefix','project','--fold-width','--type','dir','--top','1','--sort','logical');
  assert.deepEqual(small.items.map(r=>r.path),[project.items[0].path]);
  const fast = await invoke(['find','T','--exact','project empty','--layout']);
  assert.ok(fast.layoutError && fast.mode==='directory');
  assert.equal(fast.matched,1);
  for (const args of [['find',target],['find',target,'--regex','['],['find',target,'--contains',''],
      ['find',target,'--exact','x','--prefix','y'],['report',target,'--exact','x'],
      ['find',target,'--exact','x','--case-sensitive','--case-sensitive']]) await invoke(args,2);
  console.log('find: nested basenames, empty matches, width, case, regex, truncation, fallback passed');
  for (const args of [['report'],['report','T','--top','1001'],['report','T','--depth','0'],
      ['report','T','--type','x'],['report','T','--sort','mystery'],['report','T','--unknown'],
      ['report','T:relative'],['report',target,'--layout'],['report','\\\\server\\share']]) {
    await invoke(args,2);
  }
  assert.ok((await invoke(['report',`${target}\\missing`],1)).code);
  assert.equal((await invoke(['report',`${target}\\z.txt`],1)).code,267);
  console.log('CLI: one-shot JSON, drive/folder scope, Unicode paths, hard links, bounded top K, totals, fallback and errors passed');
}

module.exports = {invoke};
if (require.main === module) main().catch(e=>{console.error(e); process.exit(1);});
