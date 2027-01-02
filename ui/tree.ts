export interface Branch {
  data: Item;
  revision: number;
  index: number;
  parent?: Branch;
  depth: number;
  children?: Branch[];
  count: number;
  lastPage: number;
  loading: boolean;
}
export interface Visible {node: Branch; extra?: 'more' | 'loading' | 'empty' | 'error' | 'pending' | 'partial'}

export function rootNode(letter: string): Branch {
  return {data: {name: letter + ':\\', child:0, folder:true, link:false, size:0, allocated:0, files:0, dirs:0,
    errors:0, error:0, estimated:false, duplicate:false, modified:0},
    depth:0, revision:0, index:0, count:0, lastPage:0, loading:false};
}
export function pathOf(node: Branch) {
  const parts = [];
  for (let p: Branch | undefined = node; p; p = p.parent) parts.push(p.data.name);
  return parts.reverse().join('\\').replace('\\\\','\\');
}
export function weight(node: Branch, order: Order) {
  return order === 0 ? node.data.allocated : node.data.size;
}
export function expandable(node: Branch) {
  return !node.parent || !!node.data.child;
}

// Folder selection drives the map independently of row expansion. Cached
// sibling pages stay available when the map root changes.
export class Tree {
  readonly root: Branch;
  readonly directories = new Map<number, Branch>();
  readonly expanded = new Set<number>([0]);
  selected: Branch;
  zoom: Branch;
  ready = false;
  live = false;
  order: Order = 0;
  private autoExpand = true;
  private restoreSelection = 0;
  private restoreZoom = 0;
  get browsable() {return this.ready || this.live;}

  constructor(letter: string, private action: ExplorerApi['action']) {
    this.root = rootNode(letter);
    this.selected = this.zoom = this.root;
    this.directories.set(0, this.root);
  }

  private attach(parent: Branch, items: Item[], revision: number) {
    parent.children ??= [];
    items.forEach((data, index) => {
      const child: Branch = {parent, data, index, revision, depth:parent.depth + 1,
        lastPage:0, count:0, loading:false};
      parent.children!.push(child);
      if (data.child) {
        this.directories.set(data.child, child);
        if (revision && this.restoreSelection === data.child) { this.selected = child; this.restoreSelection = 0; }
        if (revision && this.restoreZoom === data.child) {
          this.zoom = child;
          this.restoreZoom = 0;
          this.load(child);
        }
      }
    });
  }

  preview(info: ProgressInfo) {
    Object.assign(this.root.data, {size:info.bytes, allocated:info.allocated, files:info.files,
      dirs:Math.max(0,info.dirs - 1), errors:info.errors, estimated:!!info.estimates});
    if (info.event !== 'progress') return;
    this.live = true;
    const selectedId = this.selected.data.child;
    const file = this.selected.data.folder ? undefined : this.selected;
    const zoomId = this.zoom.data.child;
    this.directories.clear();
    this.directories.set(0,this.root);
    // Bulk enumeration may allocate an ID to a child before its parent.
    // Follow actual edges, not ID order or watch order, and ignore orphans.
    const frames = new Map(info.preview.map(frame=>[frame.id,frame]));
    const queue = [this.root];
    for (const parent of queue) {
      const part = frames.get(parent.data.child);
      if (!part) continue;
      frames.delete(part.id);
      parent.children = [];
      parent.count = part.count;
      this.attach(parent,part.items,0);
      parent.children.sort((a,b)=>weight(b,this.order)-weight(a,this.order));
      for (const row of parent.children) if (row.data.child && frames.has(row.data.child)) queue.push(row);
    }
    this.selected = this.directories.get(selectedId) ?? this.root;
    if (file?.parent) this.selected = this.directories.get(file.parent.data.child)?.children?.find(n=>n.data.name===file.data.name) ?? this.root;
    this.zoom = this.directories.get(zoomId) ?? this.root;
    if (this.autoExpand) {
      const first = this.root.children?.find(n=>n.children?.length && weight(n,this.order)>0);
      if (first) {this.expanded.add(first.data.child); this.autoExpand=false;}
    }
  }

  accept(page: ViewPage) {
    if (page.order !== this.order) return;
    const parent = this.directories.get(page.id);
    if (!parent) return;
    if (page.id === 0 && page.offset === 0) {
      if (this.live) {
        this.restoreSelection = this.selected.data.child;
        this.restoreZoom = this.zoom.data.child;
        this.selected = this.zoom = this.root;
        this.directories.clear();
        this.directories.set(0,this.root);
      }
      this.live = false;
      this.ready = true;
      parent.children = [];
      Object.assign(parent.data, {size:page.size, allocated:page.allocated, files:page.files,
        dirs:page.dirs, error:page.error});
    }
    if (page.offset !== (parent.children?.length ?? 0)) return;
    parent.count = page.count;
    parent.lastPage = page.revision;
    parent.loading = false;
    this.attach(parent, page.items, page.revision);
  }

  sort(order: Order) {
    if (order === this.order) return;
    this.order = order;
    if (!this.ready) {
      for (const n of this.directories.values()) n.children?.sort((a,b) => weight(b,order)-weight(a,order));
      return;
    }
    this.restoreSelection = this.selected.data.child || this.restoreSelection;
    this.restoreZoom = this.zoom.data.child || this.restoreZoom;
    this.selected = this.zoom = this.root;
    this.directories.clear();
    this.directories.set(0, this.root);
    this.root.children = undefined;
    this.root.loading = true;
    this.action(0, 'sort', order);
  }

  load(node: Branch) {
    if (!this.ready || node.children || node.loading || !node.data.child || !node.revision) return;
    node.loading = true;
    this.action(node.revision, 'enter', node.index);
  }

  more(node: Branch) {
    if (node.loading || !node.lastPage || node.count <= (node.children?.length ?? 0)) return;
    node.loading = true;
    this.action(node.lastPage, 'more', 0);
  }

  select(node: Branch) {
    this.autoExpand = false;
    this.restoreSelection = 0;
    this.selected = node;
    for (let p = node.parent; p; p = p.parent) this.expanded.add(p.data.child);
    if (expandable(node)) {
      this.restoreZoom = 0;
      this.zoom = node;
      this.load(node);
    }
  }

  // The preview needs the whole path to reconnect the chosen folder, even
  // when its row is closed or the tree has more than 32 open branches.
  watchIds(): number[] {
    const ids = new Set<number>();
    for (let n: Branch | undefined = this.zoom; n?.parent; n = n.parent) ids.add(n.data.child);
    for (const id of [...this.expanded].reverse()) {
      if (ids.size >= 32) break;
      if (id) ids.add(id);
    }
    return [...ids].slice(0,32);
  }

  toggle(node: Branch) {
    if (!this.browsable || !expandable(node)) return;
    this.select(node);
    const id = node.data.child;
    if (this.expanded.has(id)) this.expanded.delete(id);
    else this.expanded.add(id);
  }

  collapse() {
    this.autoExpand = false;
    this.restoreSelection = this.restoreZoom = 0;
    this.expanded.clear();
    this.expanded.add(0);
    this.selected = this.zoom = this.root;
  }

  // Flatten only the open branches, without a recursion limit for deep paths.
  visible(): Visible[] {
    const result: Visible[] = [];
    const stack: Visible[] = [{node:this.root}];
    while (stack.length) {
      const row = stack.pop()!;
      result.push(row);
      const n = row.node;
      if (row.extra || !expandable(n) || !this.expanded.has(n.data.child)) continue;
      if (this.live) {
        if (!n.children) stack.push({node:n,extra:'pending'});
        else if (n.count > n.children.length) stack.push({node:n,extra:'partial'});
        else if (!n.count) stack.push({node:n,extra:n.data.error?'error':'empty'});
      } else if (this.ready) {
        this.load(n);
        if (n.loading) stack.push({node:n, extra:'loading'});
        else if (!n.count) stack.push({node:n, extra:n.data.error ? 'error':'empty'});
        else if ((n.children?.length ?? 0) < n.count) stack.push({node:n, extra:'more'});
      }
      if (n.children) for (let i = n.children.length - 1; i >= 0; i--) stack.push({node:n.children[i]});
    }
    return result;
  }
}
