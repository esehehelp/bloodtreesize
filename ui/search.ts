import {safeShellParts} from './browser.js';

// At most one search in flight. Typing replaces the queued query, never the
// directory browser or its page capabilities. Drop late results on close/reset.
export function searchDialog(api:ExplorerApi, format:(n:number)=>string) {
  const dialog = document.querySelector<HTMLDialogElement>('#search')!;
  const input = dialog.querySelector<HTMLInputElement>('#pattern')!;
  const mode = dialog.querySelector<HTMLSelectElement>('#matchMode')!;
  const kind = dialog.querySelector<HTMLSelectElement>('#matchType')!;
  const sensitive = dialog.querySelector<HTMLInputElement>('#sensitive')!;
  const width = dialog.querySelector<HTMLInputElement>('#foldWidth')!;
  const status = dialog.querySelector('#searchStatus')!;
  const list = dialog.querySelector('#matches')!;
  let order:Order = 0;
  let root = '';
  let verified = false;
  let request = 0, pending = 0, timer = 0;
  let queued = false;

  function invalidate() {
    request++;
    clearTimeout(timer);
    queued = false;
    list.replaceChildren();
  }
  function run() {
    if (!dialog.open || !input.value) return;
    if (pending) { queued = true; return; }
    pending = request;
    api.search({request,text:input.value,mode:mode.selectedIndex,kind:kind.selectedIndex,
      sensitive:sensitive.checked,width:width.checked,order});
  }
  function change(delay = 0) {
    invalidate();
    status.textContent = input.value ? '検索中…' : '走査済みの名前を検索します。';
    if (input.value) timer = window.setTimeout(run,delay);
  }
  input.oninput = e => {if (!(e as InputEvent).isComposing) change(180);};
  input.onkeydown = e => {if (e.key === 'Enter' && !e.isComposing) change();};
  for (const field of [mode,kind,sensitive,width]) field.onchange = () => change();
  dialog.querySelector<HTMLButtonElement>('#closeSearch')!.onclick = () => dialog.close();
  dialog.onclose = () => {if (!dialog.open) invalidate();};

  function show(hit:SearchResult['items'][number], index:number, id:number) {
    const row = document.createElement('div');
    row.className = 'match';
    const type = document.createElement('small');
    type.textContent = hit.kind === 'dir' ? 'フォルダー' : 'ファイル';
    const path = document.createElement('span');
    path.textContent = hit.path;
    const size = document.createElement('small');
    size.textContent = (!order && hit.estimated ? '≈ ' : '')+format(order ? hit.logicalBytes : hit.allocatedBytes);
    const reveal = document.createElement('button');
    reveal.textContent = 'Explorer で表示';
    reveal.disabled = !verified || !hit.path.startsWith(root) || !safeShellParts(hit.path.slice(3).split('\\'));
    reveal.onclick = () => {if (request === id && dialog.open) api.revealHit(id,index);};
    row.append(type,path,size,reveal);
    return row;
  }
  return {
    open(drive:Volume, basis:Order, errors:number) {
      if (!dialog.open) {
        root = drive.letter + ':\\';
        verified = !!drive.volumeId;
        order = basis;
        dialog.querySelector('#searchScope')!.textContent = `${root} 全体 ・ ${order ? '論理サイズ' : '割当容量'}順` +
          (errors ? ` ・ 一部未読（エラー ${errors} 件）` : '');
        dialog.showModal();
        change();
      }
      input.select();
      input.focus();
    },
    accept(result:SearchResult) {
      if (pending !== result.request) return;
      pending = 0;
      if (queued) { queued = false; run(); return; }
      if (request !== result.request || !dialog.open) return;
      status.textContent = result.problem ? `検索条件を確認してください：${result.problem}` :
        `${result.matched.toLocaleString('ja-JP')} 件` + (result.truncated ? `（上位 ${result.items.length} 件を表示）` : '');
      list.replaceChildren(...result.items.map((hit,i)=>show(hit,i,result.request)));
      list.scrollTop = 0;
    },
    reset() {
      dialog.close();
      invalidate();
      pending = 0;
      input.value = '';
    },
  };
}
