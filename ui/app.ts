import {account,bytes,ratio} from './layout.js';
import {Tree,expandable,pathOf,weight,type Branch,type Visible} from './tree.js';
import {drawMap} from './map.js';
import {connect} from './bridge.js';

const api = connect(window.chrome.webview);
const el = (id:string) => document.getElementById(id)!;
const button = (id:string) => el(id) as HTMLButtonElement;
const units = el('units') as HTMLSelectElement;
const scroll = el('scroll'), rows = el('rows'), map = el('map');
const count = new Intl.NumberFormat('ja-JP');
const whole = el('whole') as HTMLInputElement;
let watched = '';
let settingsLoaded = false;
const date = new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'});
let rowHeight = 24;
const density = el('density') as HTMLSelectElement;
let drives:Volume[] = [];
let drive:Volume | undefined;
let tree = new Tree('',api.action);
let flat:Visible[] = [];
let running = false;
let stats:ProgressInfo | undefined;
let started = 0;
let noticeTimer = 0;
let frame = 0;
let revealSelection = false;

function node<K extends keyof HTMLElementTagNameMap>(tag:K, text = '', cls = '') {
  const result = document.createElement(tag);
  result.className = cls;
  result.textContent = text;
  return result;
}
function icon(id:string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href',`#${id}`);
  if (id === "folder") svg.classList.add(id);
  svg.append(use);
  return svg;
}
function format(n:number) {
  if (!n) return '0B';
  const auto = units.value === 'auto';
  const power = auto ? Math.min(6,Math.max(0,Math.floor(Math.log2(n)/10))) : ['B','KiB','MiB','GiB'].indexOf(units.value);
  const amount = n / 1024 ** power;
  const suffix = auto ? ['B','KB','MB','GB','TB','PB','EB'][power] : units.value;
  return `${amount < .05 ? '<0.1' : amount.toFixed(power ? 1 : 0)}${suffix}`;
}
function pct(n:number) { return n > 0 && n < .1 ? '<0.1%' : `${n.toFixed(1)}%`; }
function notice(message:string) {
  clearTimeout(noticeTimer);
  el('notice').textContent = message;
  el('notice').hidden = !message;
  noticeTimer = window.setTimeout(() => el('notice').hidden = true,6000);
}
function setStatus(text:string) {
  el('status').textContent = text;
  el('status').classList.toggle('busy',running);
}
function capacity() {
  if (!drive) return;
  const {used,delta:gap,reserved,pool} = account(drive,stats);
  const p = ratio(used,drive.total);
  el('driveName').textContent = `${drive.letter}:`;
  el('usedBar').style.width = p + '%';
  el('usedBar').classList.toggle('full',p >= 90);
  el('percent').textContent = pct(p);
  el('used').textContent = `使用中 ${bytes(used)} / ${bytes(drive.total)}`;
  el('free').textContent = `空き ${bytes(drive.free)}`;
  const done = stats?.event === 'ready';
  const delta = done ? gap : 0;
  el('reservedBar').style.width = ratio(reserved+pool,drive.total)+'%';
  el('reservedBar').style.left = ratio(used-reserved-pool,drive.total)+'%';
  el('reservedBar').title = `OS 予約・プール制約 ${bytes(reserved+pool)}`;
  el('gap').hidden = !done;
  el('gap').textContent = (delta < 0 ? '超過 ' : '差分 ') + format(Math.abs(delta)) + ' ›';
  el('diffBar').style.width = ratio(delta,drive.total)+'%';
  el('diffBar').style.left = ratio(used-reserved-pool-Math.max(0,delta),drive.total)+'%';
  el('diffBar').title = `使用中のうちファイルに帰属しない分 ${bytes(Math.max(0,delta))}`;
}
function toolbar() {
  const disk = tree.order === 0;
  for (const [id,on] of [['disk',disk],['logical',!disk]] as const) button(id).setAttribute('aria-pressed', String(on));
  button('byDisk').classList.toggle('current',disk);
  button('bySize').classList.toggle('current',!disk);
  button('scan').disabled = !drive?.ready;
  button('scan').classList.toggle('busy',running);
  button('scan').replaceChildren(icon(running ? 'cancel' : tree.ready ? 'refreshIcon' : 'play'),
    node('span',running ? '停止' : tree.ready ? '再走査' : '走査開始'));
  button('collapse').disabled = button('expandLevel').disabled = !tree.browsable;
  button('reveal').disabled = !tree.selected.revision;
  button('rootMap').disabled = button('parentMap').disabled = !tree.browsable || !tree.zoom.parent;
  el('path').textContent = tree.browsable ? pathOf(tree.selected) : running ? '走査開始…' : 'ドライブを選択して走査開始';
  el('basis').textContent = `(${disk ? '割当容量' : '論理サイズ'} ↓)${tree.live ? ' ・ 暫定' : ''}`;
  el('path').title = el('path').textContent;
  el('mapTitle').title = pathOf(tree.zoom);
  el('mapTitle').textContent = `ツリーマップ　${pathOf(tree.zoom)}${stats ? ` (${format(weight(tree.zoom,tree.order))})` : ''}`;
  el('mapNote').textContent = !stats ? '使用中 / 空き' : running ? '集計中' : tree.live ? '暫定' : '';
  const over = disk && tree.ready && drive && account(drive,stats).delta < 0;
  if (over) el('mapNote').textContent += '（使用量超過・重複等あり）';
  el('mapNote').classList.toggle('warning',!!over);
}
function driveButtons() {
  el('volumes').replaceChildren();
  for (const d of drives) {
    const b = node('button',d.letter + ':');
    b.setAttribute('aria-pressed',String(d === drive));
    b.title = d.ready ? `${d.letter}:  空き ${bytes(d.free)} / ${bytes(d.total)}　クリックで走査` : '利用できません';
    b.disabled = !d.ready;
    b.onclick = () => { if (d !== drive || (!running && !tree.ready)) scan(d); };
    el('volumes').append(b);
  }
}
function reset(d:Volume) {
  api.stop();
  const order = tree.order;
  tree = new Tree(d.letter,api.action);
  tree.order = order;
  stats = undefined;
  watched = '';
  running = false;
  drive = d;
  scroll.scrollTop = 0;
  for (const id of ['counts','timing','links','errors']) el(id).textContent = '';
  driveButtons(); capacity(); notice('');
}
async function refresh() {
  button('refresh').disabled = true;
  try {
    drives = await api.drives();
    const same = drives.find(d => d.ready && d.letter === drive?.letter);
    if (same) {
      drive = same;
      driveButtons(); capacity();
    } else {
      const first = drives.find(d => d.ready);
      if (first) { reset(first); setStatus('待機中'); }
      else {
        api.stop(); running = false; drive = undefined; stats = undefined;
        tree = new Tree('',api.action);
        driveButtons(); setStatus('未接続');
        el('driveName').textContent = '利用可能なドライブがありません';
        for (const id of ['percent','used','free','counts','timing','links','errors']) el(id).textContent = '';
        el('usedBar').style.width = '0';
      }
    }
    if (!drive) el('gap').hidden = true;
    render();
  } catch {
    if (!drive) setStatus('ドライブの取得失敗');
    notice('ドライブの取得に失敗しました。接続と canopy.exe を確認してください。');
  } finally { button('refresh').disabled = false; }
}
function scan(d:Volume) {
  reset(d);
  running = true;
  started = performance.now();
  setStatus('走査中');
  render();
  api.scan(d.letter);
}
function stop() {
  api.stop(); running = false;
  setStatus('停止しました');
  render();
}
function progress(s:ProgressInfo) {
  stats = s;
  if (drive && s.total > 0) {
    drive.total = s.total; drive.free = s.free;
    capacity(); driveButtons();
  }
  tree.preview(s);
  el('counts').textContent = `${count.format(s.files)} ファイル　${count.format(s.dirs)} フォルダー`;
  el('timing').textContent = `${(s.ms/1000).toFixed(2)} 秒　${s.ms ? count.format(Math.round((s.files+s.dirs)*1000/s.ms)) : '—'} 項目/秒`;
  el('links').textContent = '';
  el('links').title = s.ntfs ? `NTFS　ID 取得不可 ${s.missingIds} フォルダー` : 'このボリュームではハードリンクの重複除外なし';
  const fallback = (s.estimates ? `　概算 ${s.estimates}` : '') + (s.missingIds ? `　ID 不明 ${s.missingIds}` : '');
  el('errors').textContent = `読取エラー ${count.format(s.errors)}${fallback}`;
  el('errors').classList.toggle('warning', !!s.errors || !!fallback);
  if (s.event === 'ready') {
    capacity();
    running = false;
    setStatus(s.errors ? '完了（一部未読）' : '走査完了');
    if (tree.order) api.action(0,'sort',tree.order);
  }
  render();
}
window.setInterval(() => {
  if (running && !stats) el('timing').textContent = `${((performance.now()-started)/1000).toFixed(1)} 秒`;
},200);

function shell(n:Branch, command:'menu'|'reveal', shift = false) {
  if (n.revision) api.action(n.revision,command,n.index,shift);
}
function navigateMap(n:Branch | undefined) {
  if (!tree.browsable || !n) return;
  tree.select(n);
  tree.expanded.add(n.data.child);
  render(true);
}
function bind(target:HTMLElement, n:Branch, fromMap = false) {
  target.dataset.name = n.data.name;
  target.onclick = e => {
    if (!tree.browsable) return;
    scroll.focus({preventScroll:true});
    if (fromMap) { tree.select(n); render(true); return; }
    if (e.detail === 2 || (expandable(n) && (e.target as Element).closest('.arrow'))) {
      if (expandable(n)) tree.toggle(n);
      else shell(n,'reveal');
    } else tree.select(n);
    render();
  };
  target.oncontextmenu = e => {
    e.preventDefault();
    if (!tree.ready || !n.revision) return;
    tree.select(n); render(fromMap); shell(n,'menu',e.shiftKey);
  };
}
function share(p:number) {
  const bar = node('span',pct(p),'share');
  bar.style.setProperty('--width',p + '%');
  return bar;
}
function rowFor({node:n, extra}:Visible) {
  const d = n.data, id = d.child;
  const row = node('div','',`row columns${n.parent ? '' : ' root'}`);
  row.style.setProperty('--indent',`${Math.min(n.depth + (extra ? 1 : 0),14)*16}px`);
  if (extra) {
    const text = extra === 'more' ? `次の項目を表示（残り ${count.format(n.count - n.children!.length)} 件）` :
      extra === 'pending' ? (running ? '走査待ち…':'未取得') : extra === 'partial' ? `ほか ${count.format(n.count - n.children!.length)} 件（完了後に展開）` :
      extra === 'loading' ? '読み込み中…' : extra === 'empty' ? '空のフォルダー' : `読み取りエラー ${d.error}`;
    const aux = node('button',text,'aux');
    aux.disabled = extra !== 'more';
    aux.onclick = () => {tree.more(n); render();};
    row.append(aux);
    return row;
  }
  row.setAttribute('role','treeitem');
  row.setAttribute('aria-level',String(n.depth+1));
  row.setAttribute('aria-selected',String(tree.selected === n));
  const open = expandable(n) && tree.expanded.has(id);
  const name = node('span','',open ? 'name expanded':'name');
  const arrow = node('span','','arrow');
  if (expandable(n) && tree.browsable) {
    row.setAttribute('aria-expanded', String(open));
    arrow.append(icon('arrow'));
  }
  const p = n.parent ? ratio(weight(n,tree.order),weight(n.parent,tree.order)) : 100;
  name.style.setProperty('--width',p + '%');
  const suffix = `(${d.estimated && !tree.order ? '≈' : ''}${format(weight(n,tree.order))})`;
  name.append(node('i','','guides'),arrow,icon(!n.parent ? 'drive' : d.folder ? 'folder':'file'),node('span',d.name,'title'),node('span',suffix,'inlineSize'));
  const issue = d.error ? `読取エラー ${d.error}` : d.errors ? `未読 ${d.errors}` : d.duplicate ? '重複' : d.link ? 'リンク' : '';
  if (issue) name.append(node('small',d.error || d.errors ? '!' : '↗'));
  const allocated = node('span',(d.estimated ? '≈ ' : '')+format(d.allocated),'secondary');
  const logical = node('span',format(d.size),'secondary');
  row.append(name,logical,allocated,node('span',d.folder ? count.format(d.files) : '—'),
    node('span',d.folder ? count.format(d.dirs) : '—'),share(p),node('span',d.modified ? date.format(d.modified):'—','date'));
  row.title = `${pathOf(n)}\n割当容量 ${bytes(d.allocated)}　論理 ${bytes(d.size)}\n${count.format(d.files)} ファイル　${count.format(d.dirs)} フォルダー${issue ? '\n'+issue:''}`;
  bind(row,n);
  return row;
}
function driveRow(d:Volume, i:number) {
  const row = node('div','','row columns volume');
  row.style.top = `${i*rowHeight}px`;
  row.setAttribute('aria-selected', String(d === drive));
  const name = node('span','','name');
  name.append(icon('drive'),node('b',`${d.letter}:\\`));
  const used = d.total - d.free;
  const start = node('button', d.ready ? '走査開始' : '未接続');
  start.disabled = !d.ready;
  start.onclick = e => {e.stopPropagation(); scan(d);};
  const type = ['不明','未接続','外部','ローカル','共有','光学','RAM'][d.kind];
  const value = (n:number) => d.ready ? format(n) : '—';
  row.append(name,node('span',value(d.total)),node('span',value(used),'primary'),
    node('span',value(d.free)),node('span',type),share(ratio(used,d.total)),start);
  row.onclick = () => {if (d.ready) scan(d);};
  return row;
}
function drawRows() {
  if (!running && !stats) { rows.replaceChildren(...drives.map(driveRow)); return; }
  const fragment = document.createDocumentFragment();
  const start = Math.max(0,Math.floor(scroll.scrollTop / rowHeight)-6);
  const end = Math.min(flat.length,start+Math.ceil(scroll.clientHeight / rowHeight)+14);
  for (let i=start; i<end; i++) {
    const row = rowFor(flat[i]);
    row.style.top = `${i*rowHeight}px`;
    fragment.append(row);
  }
  rows.replaceChildren(fragment);
}
function draw() {
  frame = 0;
  const idle = !running && !stats;
  flat = drive && !idle ? tree.visible() : [];
  rows.style.height = `${(idle ? drives.length : flat.length) * rowHeight}px`;
  el('driveHead').hidden = !idle;
  el('fileHead').hidden = idle;
  if (revealSelection) {
    const i = flat.findIndex(r => !r.extra && r.node === tree.selected);
    if (i >= 0) {
      const y = i*rowHeight;
      if (y < scroll.scrollTop || y+rowHeight > scroll.scrollTop+scroll.clientHeight)
        scroll.scrollTop = Math.max(0,y-scroll.clientHeight/3);
    }
    revealSelection = false;
  }
  drawRows();
  toolbar();
  if (running && tree.live) {
    const ids = tree.watchIds();
    const key = ids.join(' ');
    if (key !== watched) {watched=key; api.watch(ids);}
  }
  el('hoverItem').textContent = '';
  if (drive) drawMap(map,tree,drive,running || !!stats,format,(tile,n) => bind(tile,n,true),whole.checked,stats);
  else map.replaceChildren();
  el(idle ? 'driveHead':'fileHead').style.paddingRight = (scroll.offsetWidth-scroll.clientWidth)+'px';
}
function render(reveal = false) {
  revealSelection ||= reveal;
  if (!frame) frame = requestAnimationFrame(draw);
}
function changeOrder(order:Order) {
  if (stats?.event === 'ready' && !tree.ready) return;
  tree.sort(order);
  scroll.scrollTop = 0;
  render();
}
function expandLevel() {
  const next = flat.filter(r => !r.extra && expandable(r.node) && !tree.expanded.has(r.node.data.child));
  const level = next.reduce((min,r) => Math.min(min,r.node.depth),Infinity);
  const batch = next.filter(r => r.node.depth === level).slice(0,48);
  for (const {node:n} of batch) tree.expanded.add(n.data.child);
  if (batch.length === 48) notice('負荷を抑えるため、1 回につき最大 48 フォルダーを展開します。');
  render();
}
button('reveal').onclick = () => shell(tree.selected,'reveal');
button('expandLevel').onclick = expandLevel;
button('collapse').onclick = () => {tree.collapse(); render(true);};
button('rootMap').onclick = () => navigateMap(tree.root);
button('parentMap').onclick = () => navigateMap(tree.zoom.parent);
button('byDisk').onclick = button('disk').onclick = () => changeOrder(0);
button('bySize').onclick = button('logical').onclick = () => changeOrder(1);
button('scan').onclick = () => {if (running) stop(); else if (drive) scan(drive);};
button('refresh').onclick = refresh;
button('toggle').onclick = () => {
  const hidden = el('workspace').classList.toggle('noMap');
  button('toggle').setAttribute('aria-pressed',String(!hidden));
  render();
};
const prefs = el('prefs').querySelectorAll<HTMLInputElement|HTMLSelectElement>('select,input');
function applySettings() {
  const oldTop = scroll.scrollTop / rowHeight;
  const font = Number((el('fontSize') as HTMLSelectElement).value);
  rowHeight = font + (density.value === 'compact' ? 7 : density.value === 'large' ? 17 : 11);
  const b = document.body;
  b.dataset.face = (el('face') as HTMLSelectElement).value;
  b.dataset.contrast = (el('contrast') as HTMLSelectElement).value;
  b.classList.toggle('detailed',(el('details') as HTMLInputElement).checked);
  b.style.setProperty('--row',`${rowHeight}px`);
  b.style.setProperty('--font',`${font}px`);
  rows.style.height = `${(stats || running ? flat.length : drives.length)*rowHeight}px`;
  scroll.scrollTop = oldTop * rowHeight;
  if (settingsLoaded) {
    try {for (const p of prefs) localStorage.setItem(p.id,p instanceof HTMLInputElement ? String(p.checked) : p.value);} catch {}
  }
  capacity(); render();
}
for (const p of prefs) {
  try {
    const val = localStorage.getItem(p.id);
    if (p instanceof HTMLInputElement) p.checked = val === 'true';
    else if (val && [...p.options].some(o=>o.value===val)) p.value=val;
  } catch {}
  p.onchange = applySettings;
}
applySettings(); settingsLoaded = true;
scroll.onscroll = drawRows;
map.onpointerover = event => {
  el('hoverItem').textContent = (event.target as Element).closest<HTMLElement>('.tile')?.title ?? '';
};
map.onpointerleave = () => el('hoverItem').textContent = '';
const splitter = el('splitter');
function resizeMap(height:number) {
  const panel = el('workspace');
  const percent = Math.min(68,Math.max(15,height*100/panel.clientHeight));
  panel.style.setProperty('--mapHeight',`${percent}%`);
  splitter.setAttribute('aria-valuenow',String(Math.round(percent)));
}
splitter.onpointerdown = e => {splitter.setPointerCapture(e.pointerId); splitter.classList.add('dragging');};
splitter.onpointermove = e => {
  if (splitter.hasPointerCapture(e.pointerId)) resizeMap(el('workspace').getBoundingClientRect().bottom-e.clientY);
};
splitter.onlostpointercapture = () => splitter.classList.remove('dragging');
splitter.onkeydown = e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') resizeMap(el('chartPane').clientHeight+(e.key === 'ArrowDown' ? -28 : 28));
};
const observer = new ResizeObserver(() => render());
observer.observe(map); observer.observe(scroll);
window.addEventListener('keydown', e => {
  if (e.key === 'F5') {e.preventDefault(); if (drive && !running) scan(drive);}
  if (e.key === 'Escape' && running && !el('prefs').matches(':popover-open')) stop();
});
scroll.onkeydown = e => {
  if (!tree.browsable || e.target !== scroll) return;
  const n = tree.selected;
  const i = flat.findIndex(r => r.node === n && !r.extra);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const step = e.key === 'ArrowDown' ? 1 : -1;
    for (let j=i+step; flat[j]; j+=step) {
      if (!flat[j].extra) { tree.select(flat[j].node); break; }
      if (step > 0 && flat[j].extra === 'more') { tree.more(flat[j].node); break; }
    }
  } else if (e.key === 'Enter') {
    if (expandable(n)) tree.toggle(n); else shell(n,'reveal');
  } else if (e.key === 'ArrowRight') {
    if (!tree.expanded.has(n.data.child)) tree.toggle(n);
    else if (n.children?.length) tree.select(n.children[0]);
  } else if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
    if (e.key === 'ArrowLeft' && expandable(n) && tree.expanded.has(n.data.child)) tree.toggle(n);
    else if (n.parent) tree.select(n.parent);
  } else return;
  e.preventDefault(); render(true);
};
api.onUpdate(event => {
  switch (event.event) {
    case 'failure': running = false; tree.ready = false; setStatus('走査失敗'); notice(event.message); render(); break;
    case 'notice': notice(event.message); break;
    case 'page': tree.accept(event); if (event.id === 0 && event.error) setStatus(`ルート読取エラー ${event.error}`); render(); break;
    default: progress(event);
  }
});
void refresh();

const report = el('report') as HTMLDialogElement;
button('closeReport').onclick = () => report.close();
button('gap').onclick = () => {
  if (!stats || !drive) return;
  const data = el('accounting');
  data.replaceChildren();
  const {used,delta,reserved,pool} = account(drive,stats);
  const field = (name:string, value:string) => {
    const row = node('div','','fact');
    row.append(node('span',name), node('span',value)); data.append(row);
  };
  field('OS の使用量',bytes(used));
  field('一覧で確認した割当容量',bytes(stats.allocated));
  field('OS 予約領域',stats.spaceInfo ? bytes(reserved) : '取得不可（差分に含む）');
  if (pool) field('ストレージプールで利用不可',bytes(pool));
  field(delta >= 0 ? '差分' : '超過',`${bytes(Math.abs(delta))}  /  ${pct(ratio(Math.abs(delta),used))}`);
  data.append(node('p','差分は消せるファイルの容量とは限りません。アクセスできないフォルダー、ファイルシステムの管理情報、復元ポイント、走査中の変更などを含み得ます。下の件数から内訳のバイト数は確定できません。'));
  field('読み取りエラー（うちアクセス拒否）',`${count.format(stats.errors)}（${count.format(stats.denied)}）`);
  field('追跡しなかった再解析フォルダー',count.format(stats.links));
  field('集計したローカルのクラウドフォルダー',count.format(stats.cloud));
  field('割当容量の再照会で補った量',bytes(stats.recovered));
  field('重複を除いたハードリンク',stats.ntfs ? count.format(stats.duplicates):'ID 集計なし');
  field('割当が概算のフォルダー / ID 取得不可',`${stats.estimates} / ${stats.missingIds}`);
  if (stats.issues.length) {
    data.append(node('p',`読取エラー（先頭 ${stats.issues.length} 件）`));
    for (const issue of stats.issues) {
      const reason = issue.code === 5 || issue.code === 0xc0000022 ? 'アクセス拒否' : `エラー ${issue.code}`;
      data.append(node('div',`${reason}　${issue.path}`,'issue'));
    }
  }
  report.showModal();
};
