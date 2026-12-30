import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import binary from '@sparticuz/chromium';
import {pathToFileURL} from 'node:url';

const browser = await chromium.launch({executablePath:await binary.executablePath(),args:[...binary.args,'--allow-file-access-from-files']});
try {
  const page = await browser.newPage({viewport:{width:1290,height:803}});
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => {console.error(error); errors.push(error);});
  page.on('console', m => console.log(m.text()));
  await page.addInitScript(() => {
    const gib = 2 ** 30;
    const item = (name,child,gb,logical = gb,errors = 0) => ({name,child,folder:!!child,
      files:Math.round(gb*2847),dirs:Math.floor(gb*320),link:false,error:0,errors,
      modified:Date.UTC(2026,10,1+child%28),size:Math.round(logical*gib),allocated:Math.round(gb*gib)});
    const folders = [
      [item('Users',1,291,1307,4),item('Windows',2,42,51,12),item('Program Files',3,39,38.6),
        item('Program Files (x86)',4,21.4),item('ProgramData',5,19.5),item('$Recycle.Bin',6,10.23),
        item('msys64',7,.32),item('swapfile.sys',0,.25),item('AMD',8,.08),item('XboxGames',9,.05)],
      [item('demo',10,270,1286),item('Public',11,21)],
      [item('WinSxS',12,18,27),item('System32',13,13),item('Installer',14,11)],
      [item('Common Files',15,23),item('Microsoft',16,9),item('Tools',17,7)],
      [item('Steam',18,17.4),item('Common Files',19,4)],
      [item('Package Cache',20,14),item('NVIDIA',21,5.5)],
      [item('S-1-5-21',22,10.23)], [],[],[],
      [item('AppData',23,155,1171),item('Downloads',24,61),item('Documents',25,40),item('Desktop',26,14)],
    ];
    folders[23]=[item('Local',27,127,1143),item('Roaming',28,25),item('LocalLow',29,3)];
    folders[24]=[item('image.iso',0,39),item('Archive.zip',0,22)];
    const info = {files:2400000,dirs:400000,bytes:1414*gib,allocated:424*gib,ms:20000,errors:16,links:5000,duplicates:3034,workers:16,total:512*gib,free:48*gib,ntfs:true,estimates:0,missingIds:0};
    Object.assign(info,{reserved:8*gib,pool:0,spaceInfo:true,recovered:100,denied:8,cloud:10,issues:[{path:'C:\\Locked',code:5}]});
    let update,session;
    const sorted = (id,order) => [...(folders[id] ?? [])].sort((a,b)=>order ? b.size-a.size : b.allocated-a.allocated);
    const send = (token,data) => update({data:`${token}:${JSON.stringify(data)}`});
    const preview = [0,1,10,23,24].map(id=>({id,count:folders[id].length,items:folders[id]}));
    window.chrome ??= {};
    window.chrome.webview = {
      addEventListener:(_,callback) => update=callback,
      postMessage: msg => {
        const [op,letter,token]=msg.split(' ');
        if(op==='drives') send(0,['C','D','E','F'].map((letter,i)=>({letter,kind:3,ready:true,total:info.total,free:info.free+gib*i*110})));
        else if(op==='scan') {
          session=token;
          send(session,{...info,event:'progress',preview});
          window.finish = () => send(token,{...info,event:'ready',preview:[]});
        } else if(op==='w') window.watched=msg;
        else if(op==='s') {
          const [,id,index,order,verb]=msg.split(' ').map(Number);
          window.menu=[sorted(id,order)[index].name,verb];
        } else if(op!=='stop') {
          const [id,offset,order]=msg.split(' ').map(Number);
          const items = sorted(id,order);
          const current = session;
          setTimeout(()=>send(current,{event:'page',order,id,offset,count:items.length,
            size:items.reduce((a,b)=>a+b.size,0),allocated:items.reduce((a,b)=>a+b.allocated,0),
            error:0,files:info.files,dirs:info.dirs-1,items}),4);
        }
      },
    };
  });
  await page.goto(pathToFileURL('dist/ui/index.html').href);
  const out = process.env.ARTIFACT_DIR;
  const row = name => page.locator(`.row[data-name="${name}"]`).first();
  const mapRoot = async path => {
    await page.waitForFunction(expected => document.querySelector('#mapTitle')?.title === expected, path);
  };
  const downloads = 'C:\\Users\\demo\\Downloads';
  async function checkDownloads() {
    await mapRoot(downloads);
    await page.waitForSelector('.tile[data-name="image.iso"]');
    assert.deepEqual(await page.locator('#map .tile').evaluateAll(tiles => tiles.map(t => t.dataset.name).sort()),
      ['Archive.zip','image.iso']);
  }
  await page.waitForSelector('#volumes button');
  await page.screenshot({path:`${out}/idle.png`});
  await page.locator('#scan').click();
  await page.waitForSelector('.tile[data-name="Downloads"]');
  assert.equal(await row('Users').locator('.inlineSize').textContent(),'(291.0GB)');
  await row('demo').locator('.arrow').click();
  await row('Downloads').waitFor();
  assert.equal(await page.locator('#status').textContent(),'走査中');
  await page.waitForFunction(()=>window.watched?.includes('10'));
  await row('Downloads').click();
  await checkDownloads();
  await page.waitForFunction(()=>window.watched?.split(' ').includes('24'));
  await page.screenshot({path:`${out}/live.png`});
  await page.evaluate(()=>window.finish());
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('完了'));
  await checkDownloads();
  await page.locator('#gap').click();
  assert.match(await page.locator('#accounting').textContent(), /Locked/);
  assert.match(await page.locator('#accounting').textContent(), /8 GiB/);
  await page.screenshot({path:`${out}/gap.png`});
  await page.locator('#closeReport').click();
  await page.locator('#collapse').click();
  await row('Users').locator('.arrow').click();
  await row('demo').locator('.arrow').click();
  await row('Downloads').click();
  await checkDownloads();
  await page.locator('.tile[data-name="image.iso"]').click();
  await page.waitForSelector('.row[data-name="image.iso"][aria-selected="true"]');
  await checkDownloads();
  await row('Downloads').click({button:'right'});
  assert.deepEqual(await page.evaluate(()=>window.menu),['Downloads',0]);
  assert.ok(await row('Windows').isVisible());
  await page.mouse.move(0,0);
  await page.screenshot({path:`${out}/result.png`});
  await page.locator('#settings').click();
  await page.locator('#fontSize').selectOption('17');
  await page.locator('#density').selectOption('large');
  await page.waitForFunction(() => document.querySelector('.row')?.clientHeight >= 33);
  await page.locator('#fontSize').selectOption('13');
  await page.locator('#density').selectOption('normal');
  await page.locator('#settings').click();
  await page.locator('#collapse').click();
  await row('Users').dblclick();
  await row('demo').waitFor();
  await page.locator('#collapse').click();
  await page.locator('.tile[data-name="Downloads"] .label').click();
  await row('Downloads').waitFor();
  await checkDownloads();
  await page.locator('#parentMap').click();
  await mapRoot('C:\\Users\\demo');
  await page.waitForSelector('.tile[data-name="Documents"]');
  await page.locator('.tile[data-name="Downloads"] .label').click();
  await checkDownloads();
  await page.locator('#logical').click();
  await page.waitForFunction(()=>document.querySelector('.row[data-name="Users"] .inlineSize')?.textContent.includes('TB'));
  await checkDownloads();
  await page.locator('#disk').click();
  // Wait for the new sort order, not the previous map's still-visible tiles.
  await page.waitForFunction(()=>document.querySelector('.row[data-name="Users"] .inlineSize')?.textContent === '(291.0GB)');
  await checkDownloads();
  await page.locator('#rootMap').click();
  await mapRoot('C:\\');
  await page.waitForSelector('.tile[data-name="Windows"]');
  assert.ok(await page.locator('#parentMap').isDisabled());
  await page.setViewportSize({width:920,height:620});
  await page.locator('#toggle').click();
  assert.ok(!(await page.locator('#map').isVisible()));
  await page.locator('#toggle').click();
  await page.waitForSelector('.tile[data-name="Users"]');
  await page.screenshot({path:`${out}/small.png`});
  await page.locator('#volumes button').nth(1).click();
  await row('Users').waitFor();
  assert.equal(await page.locator('#status').textContent(),'走査中');
  await page.locator('#scan').click();
  assert.equal(await page.locator('#status').textContent(),'停止しました');
  assert.deepEqual(errors,[]);
  console.log('Live and final map roots, row and nested tile clicks, parent and root, shell, sort, resize and stop passed');
} finally {await browser.close();}
