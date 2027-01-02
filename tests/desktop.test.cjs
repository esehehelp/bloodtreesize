const {test} = require('node:test');
const assert = require('node:assert/strict');
const {DirectoryBrowser} = require('../dist/ui/browser.js');
const {Tree,pathOf} = require('../dist/ui/tree.js');
const {contents} = require('../dist/ui/map.js');
const folder = {name:'資料', folder:true, child:2, size:500, allocated:5};
const file = {name:'report.xlsx', folder:false, child:0, size:30, allocated:3};
const root = {event:'page', id:0, offset:0, items:[folder,file], count:2, size:530, allocated:8, order:0};

test('sibling pages stay usable; invalid paths and stale actions after resort are rejected', () => {
  const requests = [];
  const b = new DirectoryBrowser('C', msg => requests.push(msg));
  b.request();
  const p = b.accept(root);
  b.action(p.revision,'menu',0);
  b.action(p.revision,'enter',0);
  b.action(p.revision,'enter',0);
  const next = b.accept({...root, id:2, items:[file,{name:'..'},{name:'D:\\other'}], count:3});
  b.action(p.revision,'reveal',1);
  b.action(next.revision,'reveal',0);
  for (const i of [1,2]) assert.throws(() => b.action(next.revision,'menu',i));
  assert.equal(b.action(next.revision,'menu','../anything'),undefined);
  b.action(0,'sort',1);
  assert.equal(b.action(p.revision,'menu',0),undefined);
  assert.deepEqual(requests,['0 0 0\n','s 0 0 0 0\n','2 0 0\n','s 0 1 0 2\n','s 2 0 0 2\n','0 0 1\n']);
  assert.throws(() => new DirectoryBrowser('D:\\',()=>{}));
});

test('outstanding requests are drained in order and never aliased across epochs', () => {
  const b = new DirectoryBrowser('D',()=>{});
  b.request();
  const p = b.accept({...root,count:300});
  b.action(p.revision,'more',0);
  b.action(0,'sort',1);
  assert.throws(()=>b.accept(root));
  assert.equal(b.accept({...root,offset:2,count:300}),undefined);
  assert.equal(b.accept({...root,order:1}).order,1);
});

test('tree expansion is inline, retains siblings and includes unseen bytes in the map', () => {
  const messages = [];
  const t = new Tree('C',(...args)=>messages.push(args));
  t.accept({...root,revision:1});
  const dir = t.directories.get(2);
  t.toggle(dir);
  t.accept({...root,id:2,revision:2,items:[file],size:500,allocated:5});
  assert.deepEqual(t.visible().map(r=>r.extra || r.node.data.name),['C:\\','資料','report.xlsx','more','report.xlsx']);
  assert.equal(pathOf(dir.children[0]),'C:\\資料\\report.xlsx');
  assert.deepEqual(contents(t,dir).map(x=>x.size),[3,2]);
  t.toggle(dir);
  assert.equal(t.visible().length,3);
  t.toggle(dir);
  t.more(dir);
  t.accept({...root,id:2,offset:1,revision:3,items:[{...file,allocated:2}],allocated:5});
  assert.equal(contents(t,dir).length,2);
  assert.deepEqual(messages,[[1,'enter',0],[2,'more',0]]);
});

test('selecting a closed folder loads its map once and ignores late sibling replies', () => {
  const requests = [];
  const t = new Tree('D',(...args)=>requests.push(args));
  const sibling = {...folder,name:'空のフォルダー',child:3,size:0,allocated:0};
  const first = {...folder,size:file.size,allocated:file.allocated};
  t.accept({...root,revision:4,size:file.size,allocated:file.allocated,items:[first,sibling]});
  const a = t.directories.get(2), b = t.directories.get(3);
  t.select(a);
  t.select(a);
  assert.equal(t.zoom,a);
  assert.equal(t.expanded.has(2),false);
  t.select(b);
  t.accept({...root,id:2,revision:5,count:1,size:file.size,allocated:file.allocated,items:[file]});
  assert.equal(t.zoom,b);
  t.accept({...root,id:3,revision:6,count:0,items:[],size:0,allocated:0});
  assert.deepEqual(contents(t,t.zoom),[]);
  t.select(a);
  assert.deepEqual(contents(t,t.zoom).map(area=>area.name),[file.name]);
  t.select(a.children[0]);
  assert.equal(t.zoom,a);
  t.select(t.root);
  assert.equal(t.zoom,t.root);
  assert.deepEqual(requests,[[4,'enter',0],[4,'enter',1]]);
});

test('expanded live branches survive unordered updates and final sorted pages', () => {
  const requests = [];
  const t = new Tree('C',(...args)=>requests.push(args));
  const sub = {...folder,name:'写真',child:6};
  function preview(amount) {
    t.preview({event:'progress',files:1,dirs:3,bytes:500,allocated:amount,errors:0,estimates:0,preview:[
      {id:6,count:1,items:[{...file,allocated:amount}]},
      {id:2,count:1,items:[{...sub,allocated:amount}]},
      {id:0,count:1,items:[{...folder,allocated:amount}]},
    ]});
  }
  preview(1);
  t.toggle(t.directories.get(6));
  preview(5);
  assert.equal(t.visible().length,4);
  assert.equal(t.selected.data.child,6);
  assert.equal(t.zoom,t.selected);
  assert.equal(t.selected.data.allocated,5);
  assert.equal(t.selected.revision,0);
  assert.deepEqual(requests,[]);
  t.accept({...root,revision:2});
  t.visible();
  t.accept({...root,id:2,items:[sub],count:1,revision:3});
  assert.equal(t.selected.data.child,6);
  assert.equal(t.selected.revision,3);
  assert.equal(t.zoom,t.selected);
  assert.equal(t.live,false);
  assert.ok(t.expanded.has(6));
});

test('volume metadata can allocate child directory numbers before parents', () => {
  const t = new Tree('C',()=>{});
  t.preview({event:'progress',mode:'layout',files:1,dirs:3,bytes:30,allocated:3,preview:[
    {id:1,count:1,items:[file]},
    {id:0,count:1,items:[{...folder,child:9}]},
    {id:9,count:1,items:[{...folder,child:1,name:'内側'}]},
  ]});
  assert.equal(pathOf(t.directories.get(1).children[0]),'C:\\資料\\内側\\report.xlsx');
});
