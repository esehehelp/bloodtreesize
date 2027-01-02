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
    const info = {mode:'directory',layoutError:0,layoutMs:0,layoutRecords:2800000,files:2400000,dirs:400000,bytes:1414*gib,allocated:424*gib,ms:20000,errors:16,links:5000,duplicates:3034,workers:16,total:512*gib,free:48*gib,ntfs:true,estimates:0,missingIds:0};
    Object.assign(info,{reserved:8*gib,pool:0,spaceInfo:true,spaceScope:'volume',recovered:100,denied:8,cloud:10,issues:[{path:'C:\\Locked',code:5}]});
    window.media = ['C','D','E','F'].map((letter,i)=>({letter,volumeId:'id-'+letter,spaceScope:'reported',spaceInfo:false,kind:3,ready:true,total:info.total,free:info.free+gib*i*110}));
    window.scans = 0;
    window.queries = [];
    let update,session;
    const sorted = (id,order) => [...(folders[id] ?? [])].sort((a,b)=>order ? b.size-a.size : b.allocated-a.allocated);
    const send = (token,data) => update({data:`${token}:${JSON.stringify(data)}`});
    const preview = [0,1,10,23,24].map(id=>({id,count:folders[id].length,items:folders[id]}));
    window.chrome ??= {};
    window.chrome.webview = {
      addEventListener:(_,callback) => update=callback,
      postMessage: msg => {
        const [op,letter,token,parallel]=msg.split(' ');
        if(op==='drives') send(0,window.media);
        else if(op==='scan' || op==='bulk') {
          window.scans++;
          session=token;
          info.volumeId=window.media.find(v=>v.letter===letter).volumeId;
          window.preferred = parallel;
          window.mode = op;
          info.mode = op === 'bulk' ? 'layout' : 'directory';
          window.fallback = () => send(token,{...info,mode:'directory',layoutError:5,layoutStage:'open',layoutMs:12,event:'progress',preview:[preview[0]]});
          info.timing = {readUs:10020,mergeUs:1250,previewUs:342,rounds:6,parallel:Number(parallel)||4,fixed:!!parallel};
          send(session,{...info,event:'progress',preview});
          window.finish = (volumeId=info.volumeId) => send(token,{...info,volumeId,event:'ready',preview:[]});
        } else if(op==='w') window.watched=msg;
        else if(op==='q') {
          const [,request,mode,kind,sensitive,width,order,...units] = msg.split(' ').map(Number);
          const text = String.fromCharCode(...units);
          const current = session;
          window.queries.push({request,mode,kind,sensitive,width,order,text});
          const items = [{path:`C:\\Users\\demo\\${text}`,kind:'dir',allocatedBytes:0,logicalBytes:0}];
          const answer = () => send(current,{event:'search',request,problem:'',matched:86,truncated:true,items});
          if (text==='hold') window.resume = answer;
          else answer();
        } else if(op==='h') window.hit=msg;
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
  assert.match(await page.locator('#timing').getAttribute('title'), /並列度 4（自動/);
  await page.waitForFunction(()=>window.watched?.includes('10'));
  await row('Downloads').click();
  await checkDownloads();
  await page.waitForFunction(()=>window.watched?.split(' ').includes('24'));
  await page.screenshot({path:`${out}/live.png`});
  await page.evaluate(()=>window.finish());
  // 'ready' updates the status before the final root page replaces the preview.
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('完了') &&
    !document.querySelector('#basis')?.textContent.includes('暫定'));
  await checkDownloads();
  await page.keyboard.press('Control+f');
  await page.locator('#search').waitFor();
  assert.match(await page.locator('#searchScope').textContent(), /一部未読/);
  await page.locator('#matchMode').selectOption({index:1});
  await page.locator('#matchType').selectOption({index:2});
  await page.locator('#foldWidth').check();
  await page.locator('#pattern').fill('hold');
  await page.waitForFunction(()=>!!window.resume);
  await page.locator('#pattern').fill('Ｐroject 資料📁');
  await page.locator('#pattern').press('Enter');
  await page.evaluate(()=>window.resume());
  await page.waitForSelector('.match');
  const queries=await page.evaluate(()=>window.queries);
  assert.equal(queries.length,2);
  const {request,...args}=queries[1];
  assert.deepEqual(args,{mode:1,kind:2,sensitive:0,width:1,order:0,text:'Ｐroject 資料📁'});
  assert.equal(await page.locator('.match span').textContent(),'C:\\Users\\demo\\Ｐroject 資料📁');
  assert.match(await page.locator('#searchStatus').textContent(), /86 件.*上位/);
  await page.locator('.match button').click();
  assert.equal(await page.evaluate(()=>window.hit),`h ${request} 0`);
  await page.screenshot({path:`${out}/search.png`});
  await page.locator('#closeSearch').click();
  assert.equal(await page.evaluate(()=>window.scans),1);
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
  await page.locator('#parallel').selectOption('2');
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
  assert.equal(await page.evaluate(()=>window.preferred),'2');
  assert.match(await page.locator('#timing').getAttribute('title'),/並列度 2（固定/);
  await page.locator('#scan').click();
  assert.equal(await page.locator('#status').textContent(),'停止しました');
  await page.locator('#settings').click();
  await page.locator('#layout').check();
  await page.locator('#settings').click();
  await page.locator('#scan').click();
  await row('demo').waitFor();
  assert.equal(await page.evaluate(()=>window.mode),'bulk');
  assert.equal(await page.locator('#status').textContent(),'一括走査中');
  await page.evaluate(()=>window.fallback());
  await page.waitForFunction(()=>document.querySelector('#links').textContent.includes('一括不可'));
  await row('demo').waitFor({state:'detached'});
  assert.match(await page.locator('#status').getAttribute('title'),/アクセス拒否/);
  await page.locator('#scan').click();
  await page.locator('#scan').click();
  await page.evaluate(()=>window.finish());
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('完了'));
  const refresh = () => page.locator('#refresh').click();
  await refresh();
  await row('Users').waitFor();
  assert.match(await page.locator('#counts').textContent(), /ファイル/);
  await page.evaluate(()=>Object.assign(window.media[1],{total:100*2**30,free:40*2**30,spaceScope:'caller'}));
  await refresh();
  assert.match(await page.locator('#used').textContent(), /クォータ.*60 GiB.*100 GiB/);
  assert.match(await page.locator('#free').textContent(), /40 GiB/);
  assert.doesNotMatch(await page.locator('#gap').textContent(), /差分|超過/);
  await page.locator('#gap').click();
  assert.match(await page.locator('#accounting').textContent(), /照合はできません/);
  await page.locator('#closeReport').click();
  // Same letter and same capacity, different media. Late packets must be ignored.
  await page.evaluate(()=>window.media[1].volumeId='replacement');
  await refresh();
  await row('Users').waitFor({state:'detached'});
  await page.evaluate(()=>window.finish());
  assert.equal(await page.locator('#counts').textContent(),'');
  assert.ok(await page.locator('#gap').isHidden());
  assert.ok(await page.locator('#reveal').isDisabled());
  assert.equal(await page.locator('#driveName').textContent(),'D:');
  await page.locator('#scan').click();
  await row('Users').waitFor();
  await page.evaluate(()=>window.media[1].volumeId='');
  await refresh();
  await row('Users').waitFor({state:'detached'});
  assert.match(await page.locator('#driveName').textContent(),/未確認/);
  await page.locator('#scan').click();
  await row('Users').waitFor();
  await refresh();
  await row('Users').waitFor({state:'detached'});
  await page.evaluate(()=>window.media[1].ready=false);
  await refresh();
  assert.equal(await page.locator('#driveName').textContent(),'C:');
  // A mismatched ready packet must invalidate the preview even without refresh.
  await page.locator('#scan').click();
  await row('Users').waitFor();
  await page.evaluate(()=>window.finish('unexpected-replacement'));
  await row('Users').waitFor({state:'detached'});
  assert.equal(await page.locator('#counts').textContent(),'');
  assert.match(await page.locator('#status').textContent(), /再確認/);
  await page.evaluate(()=>window.media=[]);
  await refresh();
  assert.equal(await page.locator('#status').textContent(),'未接続');
  console.log('Search reuse, Unicode, stale replies, quota, refresh and media replacement passed');
  assert.deepEqual(errors,[]);
  console.log('Live and final map roots, row and nested tile clicks, parent and root, shell, sort, resize and stop passed');
} finally {await browser.close();}
