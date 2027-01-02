const {test} = require("node:test");
const assert = require("node:assert/strict");
const {treemap, ratio, bytes} = require("../dist/ui/layout.js");
test('treemap fills both orientations, proportionally and without overlap', () => {
  for (const [width,height] of [[660,301],[302,487],[300,300]]) {
    const items = Array.from({length:256}, (_,i) => ({size: (255-i)**2}));
    const total = items.reduce((n,it) => n + it.size, 0);
    const blocks = treemap(items,width,height);
    assert.ok(blocks.some(b => b.index === -1));
    assert.equal(blocks.reduce((n,b) => n + b.size, 0), total);
    for (const a of blocks) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x+a.w <= width+1e-6 && a.y+a.h <= height+1e-6);
      assert.ok(Math.abs(a.w*a.h/(width*height) - a.size/total) < 1e-8);
      for (const b of blocks) if (a !== b) {
        assert.ok(a.x+a.w <= b.x+1e-6 || b.x+b.w <= a.x+1e-6 || a.y+a.h <= b.y+1e-6 || b.y+b.h <= a.y+1e-6);
      }
    }
  }
});

test('empty folders, singletons and IEC units', () => {
  assert.deepEqual(treemap([{size:0}],100,100), []);
  assert.deepEqual(treemap([{size:1}],100,100), [{x:0, y:0, w:100, h:100, index:0, size:1}]);
  assert.equal(bytes(0), '0 B');
  assert.equal(bytes(1024**4), '1 TiB');
  assert.equal(ratio(0,0), 0);
});

test('reserve, listed bytes and residual are independent; overage is not hidden', () => {
  const {account} = require('../dist/ui/layout.js');
  const drive = {total:1000,free:100,spaceScope:'volume',spaceInfo:true,reserved:90,pool:10};
  const info = {allocated:700};
  assert.equal(account(drive,info).delta,100);
  assert.equal(account({...drive,spaceScope:'reported',spaceInfo:false},info).delta,200);
  assert.equal(account(drive,{...info,allocated:950}).delta,-150);
});

test('refresh with only caller capacity does not reuse physical reserves or compare allocations', () => {
  const {account} = require('../dist/ui/layout.js');
  const scan = {spaceInfo:true,reserved:90,pool:10,allocated:700};
  const quota = {total:100,free:40,spaceScope:'caller',spaceInfo:false};
  assert.deepEqual(account(quota,scan), {used:60,reserved:0,pool:0,files:700,delta:undefined});
});
