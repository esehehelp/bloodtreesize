import {account,treemap} from './layout.js';
import {weight, type Branch, type Tree} from './tree.js';

export type Area = {name:string; size:number; node?:Branch; tone?:string};
type Box = {x:number; y:number; w:number; h:number};
const hues = [210,176,250,200,34,330,222,156,266];

// Include unloaded pages in the denominator. Their contribution must not be
// silently redistributed among the first 256 entries of a large folder.
export function contents(tree: Tree, parent: Branch): Area[] {
  const all = (parent.children ?? []).map(node => ({node, name:node.data.name, size:weight(node, tree.order)}));
  const rest = weight(parent, tree.order) - all.reduce((sum, a) => sum + a.size, 0);
  const areas: Area[] = all.filter(a => a.size > 0);
  if (rest > 0) areas.push({name:'その他の項目', size:rest, tone:'#465162'});
  return areas;
}

export function drawMap(map: HTMLElement, tree: Tree, drive: Volume, active: boolean,
    format: (bytes:number) => string, bind: (tile:HTMLElement, n:Branch) => void, whole = false, stats?:ProgressInfo) {
  const top = tree.zoom;
  const width = map.clientWidth, height = map.clientHeight;
  if (!width || !height) return;
  // A newly selected folder may be outside the preloaded map. Never
  // represent its entire size as an 'other' tile while waiting for its page.
  const waiting = active && !top.children;
  const areas = waiting ? [] : contents(tree,top);
  const {used,reserved,pool,delta} = account(drive,stats);
  if (!active) {
    areas.push({name:'使用中',size:used,tone:'#305986'}, {name:'空き領域',size:drive.free,tone:'#236150'});
  } else if (!waiting && whole && tree.ready && top === tree.root && !tree.order && delta !== undefined && delta >= 0) {
    areas.push({name:'空き領域', size:drive.free, tone:'#226254'},
      {name:'OS 予約・プール制約',size:reserved+pool,tone:'#605342'},
      {name:'差分',size:delta,tone:'#454d5c'});
  }
  const fragment = document.createDocumentFragment();
  let budget = 28;
  function paint(parts:Area[], box:Box, depth:number, baseHue = 210) {
    for (const rect of treemap(parts,box.w,box.h)) {
      const {index,size,w,h} = rect;
      if (w < 2 || h < 2) continue;
      const part: Area = parts[index] ?? {name:'その他',size,tone:'#424d5f'};
      const n = part.node;
      const hue = !depth ? hues[index % hues.length] : baseHue + (index % 5 - 2) * 4;
      const x = rect.x + box.x, y = rect.y + box.y;
      const tile = document.createElement('div');
      tile.className = 'tile';
      const nested = n?.data.child && w >= 96 && h >= 60 && depth < 6 && tree.browsable && budget > 0;
      if (nested) { budget--; tree.load(n); }
      const children = nested && n.children?.length ? contents(tree,n) : [];
      if (!children.length) tile.classList.add('leaf');
      const fill = part.tone ?? `hsl(${hue} 32% ${22 + depth * 2.3 + (index % 3) * 2}%)`;
      Object.assign(tile.style, {left:`${x}px`, top:`${y}px`, width:`${w}px`, height:`${h}px`});
      tile.style.setProperty('--fill',fill);
      tile.title = `${part.name} (${format(size)})`;
      if (w > 40 && h >= 19) {
        const label = document.createElement('div');
        label.className = 'label';
        if (n?.data.folder && w > 145) {
          const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
          const use = document.createElementNS(svg.namespaceURI,'use');
          use.setAttribute('href','#folder');
          svg.append(use);
          label.append(svg);
        }
        const name = document.createElement('b');
        name.textContent = part.name;
        label.append(name);
        const value = document.createElement('span');
        value.textContent = `(${format(size)})`;
        // Never clip half a number into a narrow tile; the entire label is
        // also available unabridged on the map's hover line and in the tree.
        if (w >= 40 + value.textContent.length * 7) label.append(value);
        tile.append(label);
      }
      if (n && tree.browsable) {
        tile.classList.add('interactive');
        if (n === tree.selected) tile.classList.add('chosen');
        bind(tile,n);
      }
      fragment.append(tile);
      if (children.length) paint(children, {x:x+3,y:y+21,w:w-6,h:h-24}, depth+1, hue);
    }
  }
  paint(areas,{x:0,y:0,w:width,h:height},0);
  if (!fragment.childElementCount) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    if (top.data.error) empty.textContent = `読み取りエラー ${top.data.error}`;
    else if (waiting) empty.textContent = tree.live ? '走査待ち…' : '読み込み中…';
    else empty.textContent = tree.ready ? 'この階層に面積を表示できる項目はありません' : '容量を集計中…';
    fragment.append(empty);
  }
  map.replaceChildren(fragment);
}
