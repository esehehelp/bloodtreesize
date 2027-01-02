// Real Win64 child + private Wine volume, not a mock of the pipe or traversal.
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {once} = require('node:events');

async function main() {
  const root = '/tmp/drive';
  // Exercise several batches of directories and a multi-buffer, paginated folder.
  const dirs = 1100, perDir = 90, extra = 1200;
  for (let i = 0; i < dirs; ++i) {
    const folder = `${root}/dir-${i}`;
    fs.mkdirSync(folder);
    for (let j = 0; j < perDir; ++j) fs.writeFileSync(`${folder}/file-${j}`, '');
  }
  const name = '日本語 📂';
  fs.mkdirSync(`${root}/${name}`);
  for (let i = 0; i < extra; ++i) fs.writeFileSync(`${root}/${name}/資料 ${i}.txt`, '');
  fs.writeFileSync(`${root}/${name}/先頭.txt`, 'Hello');
  fs.writeFileSync(`${root}/a b.txt`, 'abc');
  fs.linkSync(`${root}/a b.txt`, `${root}/dir-0/hardlink.txt`);
  const child = spawn(process.env.WINELOADER, ['/tmp/src/dist/canopy.exe', 'scan', 'T'], {stdio:['pipe','pipe','inherit']});
  const close = once(child, 'close');
  const lines = createInterface({input: child.stdout});
  const pages = [];
  const search = (id,text,mode=2) => child.stdin.write(`q ${id} ${mode} 1 0 0 1 ${text.split('').map(c=>c.charCodeAt(0)).join(' ')}\n`);
  const after = `${root}/added-after-scan.txt`;
  let searches = 0, searchStarted;
  let preview = false;
  let nested=false, resolved=false, identity;
  for await (const line of lines) {
    if (line.startsWith('!')) {
      assert.equal(line,`!rT:\\${name}\\先頭.txt`);
      resolved=true;
      child.stdin.end();
      continue;
    }
    const data = JSON.parse(line);
    if (data.event === 'progress') {
      identity ??= data.volumeId;
      if (!preview) child.stdin.write('w 0 1 2 3\n');
      preview ||= data.preview.length > 0;
      nested ||= data.preview.some(part=>part.id !== 0 && part.items.length>0);
      continue;
    }
    if (data.event === 'ready') {
      console.log('Synthetic Wine drive:', data);
      assert.ok(identity && typeof identity === 'string');
      assert.equal(identity,data.volumeId);
      assert.equal(data.errors, 0);
      assert.ok(preview && nested);
      assert.equal(data.files, dirs * perDir + extra + 3);
      assert.equal(data.duplicates, 1);
      assert.equal(data.bytes, 11);
      assert.equal(data.dirs, dirs + 2);
      // Add another name after ready. All queries must see the frozen arena.
      fs.writeFileSync(after,'new',{flag:'wx'});
      searchStarted = performance.now();
      search(1,'added-after-scan.txt');
      search(2,'[',3);
      search(3,'先頭.TXT');
      search(4,'file-',1);
      continue;
    }
    if (data.event === 'search') {
      assert.equal(data.request,++searches);
      if (searches===1) assert.equal(data.matched,0);
      if (searches===2) assert.match(data.problem,/regular expression/);
      if (searches===3) {
        assert.equal(data.matched,1);
        assert.equal(data.items[0].path,`T:\\${name}\\先頭.txt`);
      }
      if (searches===4) {
        assert.equal(data.matched,dirs * perDir);
        assert.equal(data.truncated,true);
        assert.equal(data.items.length,32);
        console.log('Cached queries (3 literals + 1 rejected regex, including pipe), ms:', (performance.now()-searchStarted).toFixed(2));
        fs.unlinkSync(after);
        child.stdin.write('0 0 1\n');
      }
      continue;
    }
    assert.equal(data.event, 'page');
    pages.push(data);
    if (pages.length === 1) {
      assert.equal(data.items[0].name, name);
      assert.equal(data.items[0].files, extra + 1);
      assert.equal(data.items[0].size, 5);
      assert.equal(data.size, 11);
      assert.equal(data.dirs, dirs + 1);
      assert.equal(data.order, 1);
      const id = data.items[0].child;
      child.stdin.write(`${id} 0 1\n${id} 1024 1\n`);
    }
    if (pages.length === 3) child.stdin.write(`s ${data.id} 0 1 2\n`);
  }
  const [code] = await close;
  assert.equal(code, 0);
  assert.ok(resolved);
  assert.equal(searches,4);
  assert.equal(pages.length, 3);
  assert.equal(pages[1].items[0].name, '先頭.txt');
  assert.equal(pages[2].items.length, extra + 1 - 1024);
  console.log('Win64 pipe and paging passed');
}
main().catch(e => {console.error(e); process.exit(1);});
