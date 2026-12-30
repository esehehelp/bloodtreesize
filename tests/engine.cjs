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
  let preview = false;
  let nested=false, resolved=false;
  for await (const line of lines) {
    if (line.startsWith('!')) {
      assert.equal(line,`!rT:\\${name}\\先頭.txt`);
      resolved=true;
      child.stdin.end();
      continue;
    }
    const data = JSON.parse(line);
    if (data.event === 'progress') {
      if (!preview) child.stdin.write('w 0 1 2 3\n');
      preview ||= data.preview.length > 0;
      nested ||= data.preview.some(part=>part.id !== 0 && part.items.length>0);
      continue;
    }
    if (data.event === 'ready') {
      console.log('Synthetic Wine drive:', data);
      assert.equal(data.errors, 0);
      assert.ok(preview && nested);
      assert.equal(data.files, dirs * perDir + extra + 3);
      assert.equal(data.duplicates, 1);
      assert.equal(data.bytes, 11);
      assert.equal(data.dirs, dirs + 2);
      child.stdin.write('0 0 1\n');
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
  assert.equal(pages.length, 3);
  assert.equal(pages[1].items[0].name, '先頭.txt');
  assert.equal(pages[2].items.length, extra + 1 - 1024);
  console.log('Win64 pipe and paging passed');
}
main().catch(e => {console.error(e); process.exit(1);});
