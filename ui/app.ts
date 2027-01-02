import {account,bytes,ratio} from './layout.js';
import {Tree,expandable,pathOf,weight,type Branch,type Visible} from './tree.js';
import {drawMap} from './map.js';
import {searchDialog} from './search.js';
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
  const scope = drive.spaceScope;
  const p = ratio(used,drive.total);
  el('driveName').textContent = `${drive.letter}:${drive.volumeId ? '' : '（媒体未確認）'}`;
  el('usedBar').style.width = p + '%';
  el('usedBar').classList.toggle('full',p >= 90);
  el('percent').textContent = scope === 'unknown' ? '' : pct(p);
  el('used').textContent = scope === 'unknown' ? '容量取得不可' : `${scope === 'caller' ? 'クォータ内 ' : ''}使用中 ${bytes(used)} / ${bytes(drive.total)}`;
  el('free').textContent = scope === 'unknown' ? '' : `空き ${bytes(drive.free)}`;
  const done = stats?.event === 'ready';
  const delta = done ? gap ?? 0 : 0;
  el('reservedBar').style.width = ratio(reserved+pool,drive.total)+'%';
  el('reservedBar').style.left = ratio(used-reserved-pool,drive.total)+'%';
  el('reservedBar').title = `OS 予約・プール制約 ${bytes(reserved+pool)}`;
  el('gap').hidden = !done;
  el('gap').textContent = gap === undefined ? '集計の内訳 ›' : (delta < 0 ? '超過 ' : '差分 ') + format(Math.abs(delta)) + ' ›';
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
  button('find').disabled = !tree.ready;
  button('reveal').disabled = !tree.ready || !drive?.volumeId || !tree.selected.revision;
  button('rootMap').disabled = button('parentMap').disabled = !tree.browsable || !tree.zoom.parent;
  el('path').textContent = tree.browsable ? pathOf(tree.selected) : running ? '走査開始…' : 'ドライブを選択して走査開始';
  el('basis').textContent = `(${disk ? '割当容量' : '論理サイズ'} ↓)${tree.live ? ' ・ 暫定' : ''}`;
  el('path').title = el('path').textContent;
  el('mapTitle').title = pathOf(tree.zoom);
  el('mapTitle').textContent = `ツリーマップ　${pathOf(tree.zoom)}${stats ? ` (${format(weight(tree.zoom,tree.order))})` : ''}`;
  el('mapNote').textContent = !stats ? '使用中 / 空き' : running ? '集計中' : tree.live ? '暫定' : '';
  const over = disk && tree.ready && drive && (account(drive,stats).delta ?? 0) < 0;
  if (over) el('mapNote').textContent += '（使用量超過・重複等あり）';
  el('mapNote').classList.toggle('warning',!!over);
}
function driveButtons() {
  el('volumes').replaceChildren();
  for (const d of drives) {
    const b = node('button',d.letter + ':');
    b.setAttribute('aria-pressed',String(d === drive));
    b.title = d.ready ? `${d.letter}:  ${d.spaceScope === 'caller' ? 'クォータ内 ' : ''}空き ${bytes(d.free)} / ${bytes(d.total)}　クリックで走査` : '利用できません';
    b.disabled = !d.ready;
    b.onclick = () => { if (d !== drive || (!running && !tree.ready)) scan(d); };
    el('volumes').append(b);
  }
}
function reset(d?:Volume) {
  api.stop();
  const order = tree.order;
  tree = new Tree(d?.letter ?? '',api.action);
  flat = [];
  search.reset();
  report.close();
  el('accounting').replaceChildren();
  tree.order = order;
  stats = undefined;
  watched = '';
  el('timing').title = '';
  el('status').title = '';
  el('links').title = '';
  running = false;
  drive = d;
  scroll.scrollTop = 0;
  for (const id of ['counts','timing','links','errors']) el(id).textContent = '';
  driveButtons(); notice('');
  if (d) capacity();
  else {
    el('driveName').textContent = '利用可能なドライブがありません';
    for (const id of ['percent','used','free']) el(id).textContent = '';
    for (const id of ['usedBar','reservedBar','diffBar']) el(id).style.width = '0';
    el('gap').hidden = true;
  }
}
function stale() {
  drives = [];
  reset();
  setStatus('媒体を再確認してください');
  notice('走査対象が変わった可能性があります。ドライブ一覧を更新して再走査してください。');
  render();
}
async function refresh() {
  button('refresh').disabled = true;
  try {
    drives = await api.drives();
    const same = drives.find(d => d.ready && d.letter === drive?.letter);
    if (same?.volumeId && same.volumeId === drive?.volumeId) {
      drive = same;
      driveButtons(); capacity();
    } else {
      const hadScan = running || !!stats;
      reset(same ?? drives.find(d => d.ready));
      setStatus(drive ? '待機中' : '未接続');
      if (hadScan) notice('走査時と同じ媒体であることを確認できないため、結果を破棄しました。');
    }
    render();
  } catch {
    drives = [];
    reset();
    setStatus('ドライブの取得失敗');
    notice('ドライブの取得に失敗しました。接続と canopy.exe を確認してください。');
    render();
  } finally { button('refresh').disabled = false; }
}
function scan(d:Volume) {
  reset(d);
  running = true;
  started = performance.now();
  setStatus('走査中');
  render();
  api.scan(d.letter, Number((el('parallel') as HTMLSelectElement).value), (el('layout') as HTMLInputElement).checked);
}
function stop() {
  api.stop(); running = false;
  setStatus('停止しました');
  render();
}
function scanMode(s:ProgressInfo) {
  if (s.mode === 'layout') return s.workers > 1 ? 'NTFS 一括（先読みあり）' : 'NTFS 一括（逐次）';
  if (!s.layoutError) return '通常走査';
  const reason = ({5:'アクセス拒否',13:'メタデータの不整合',50:'非対応'} as Record<number,string>)[s.layoutError];
  const stage = ({open:'ボリューム',query:'取得',record:'解析',tree:'階層'} as Record<string,string>)[s.layoutStage] ?? '一括';
  return `通常走査（${stage}: ${reason ?? 'エラー '+s.layoutError}・${s.layoutMs} ms）`;
}
function progress(s:ProgressInfo) {
  if (!drive || drive.volumeId !== s.volumeId) return stale();
  if (stats && stats.mode !== s.mode) {
    // No numeric ID or partial aggregate survives a failed layout attempt.
    const order = tree.order;
    tree = new Tree(drive!.letter,api.action);
    tree.order = order;
    watched = '';
    scroll.scrollTop = 0;
  }
  stats = s;
  el('status').title = scanMode(s);
  if (s.event === 'progress') setStatus(s.mode === 'layout' ? '一括走査中' : '走査中');
  if (s.event === 'ready') {
    const {total,free,spaceScope,reserved,pool,spaceInfo} = s;
    Object.assign(drive,{total,free,spaceScope,reserved,pool,spaceInfo});
    capacity(); driveButtons();
  }
  tree.preview(s);
  el('counts').textContent = `${count.format(s.files)} ファイル　${count.format(s.dirs)} フォルダー`;
  el('timing').textContent = `${(s.ms/1000).toFixed(2)} 秒　${s.ms ? count.format(Math.round((s.files+s.dirs)*1000/s.ms)) : '—'} 項目/秒`;
  if (s.timing) {
    const {fixed,parallel,readUs,mergeUs,previewUs,rounds} = s.timing;
    el('timing').title = [
      scanMode(s),
      ...(s.mode === 'layout' ? [] : [`並列度 ${parallel}（${fixed ? '固定' : '自動調整の基準値'} / 上限 ${Math.min(64,s.workers)}）`]),
      `列挙・待機 ${(readUs/1000).toFixed(1)} ms`,
      `集計 ${(mergeUs/1000).toFixed(1)} ms`,
      `プレビュー送信 ${(previewUs/1000).toFixed(1)} ms`,
      `${count.format(rounds)} バッチ`,
    ].join('\n');
  }
  el('links').textContent = s.mode === 'layout' ? `一括 ${count.format(s.layoutRecords)} レコード` : s.layoutError ? '一括不可 → 通常' : '';
  el('links').title = s.mode === 'layout' || s.layoutError ? scanMode(s) : s.ntfs ? `NTFS　ID 取得不可 ${s.missingIds} フォルダー` : 'このボリュームではハードリンクの重複除外なし';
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
  if (!drive?.volumeId) return notice('媒体未確認のため Explorer 操作はできません。');
  if (tree.ready && n.revision && !button('refresh').disabled) api.action(n.revision,command,n.index,shift);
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
  if (d.spaceScope === 'caller') row.title = `${type} ・ ユーザーのクォータ内の容量`;
  const value = (n:number) => d.ready ? format(n) : '—';
  row.append(name,node('span',value(d.total)),node('span',value(used),'primary'),
    node('span',value(d.free)),node('span',d.spaceScope === 'caller' ? 'クォータ' : type),share(ratio(used,d.total)),start);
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
const search = searchDialog(api,format);
button('find').onclick = () => {
  if (tree.ready && drive && stats) search.open(drive,tree.order,stats.errors);
};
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
  if (e.ctrlKey && e.key.toLowerCase() === 'f' && !report.open) {
    e.preventDefault(); button('find').click(); return;
  }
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
    case 'stale': stale(); break;
    case 'search': search.accept(event); break;
    case 'failure': search.reset(); running = false; tree.ready = false; setStatus('走査失敗'); notice(event.message); render(); break;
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
  field('走査方式',scanMode(stats));
  if (stats.layoutError) field('一括走査の中断位置',`${count.format(stats.layoutRecords)} 件処理後 / コード ${stats.layoutError}`);
  field('一覧で確認した割当容量',bytes(stats.allocated));
  if (delta === undefined) {
    if (drive.spaceScope === 'caller') field('ユーザーのクォータ内の使用量',bytes(used));
    data.append(node('p','ドライブ全体の使用量が不明なため、割当容量との照合はできません。'));
  } else {
    field(drive.spaceScope === 'reported' ? 'OS の使用量（報告値）' : 'OS の使用量',bytes(used));
    if (drive.spaceScope === 'reported') data.append(node('p','全体の空きとユーザーの利用可能量が同じため、OS の報告値で照合しています。クォータによっては総容量が制限されていることがあります。'));
    field('OS 予約領域',drive.spaceInfo ? bytes(reserved) : '取得不可（差分に含む）');
    if (pool) field('ストレージプールで利用不可',bytes(pool));
    field(delta >= 0 ? '差分' : '超過',`${bytes(Math.abs(delta))}  /  ${pct(ratio(Math.abs(delta),used))}`);
    data.append(node('p','差分は消せるファイルの容量とは限りません。アクセスできないフォルダー、ファイルシステムの管理情報、復元ポイント、走査中の変更などを含み得ます。下の件数から内訳のバイト数は確定できません。'));
  }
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
