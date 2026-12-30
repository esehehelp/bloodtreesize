
type Request = {id: number; offset: number; path: string[]; order: Order; epoch: number};
let revision = 0;

// Each loaded page is a capability. Expanding a sibling must not invalidate
// its neighbours; changing sort order or dropping the process invalidates all.
export class DirectoryBrowser {
  private pages = new Map<number, {page: Page; path: string[]}>();
  private pending: Request[] = [];
  private issued = new Set<string>();
  private order: Order = 0;
  private epoch = 0;

  constructor(private letter: string, private send: (line: string) => void) {
    if (!/^[A-Z]$/.test(letter)) throw Error('Invalid volume');
  }

  request(id = 0, offset = 0, path = [`${this.letter}:\\`]) {
    const key = `${id} ${offset}`;
    if (this.issued.has(key)) return;
    this.issued.add(key);
    this.pending.push({id, offset, path, order: this.order, epoch: this.epoch});
    this.send(`${key} ${this.order}\n`);
  }

  accept(page: Page): ViewPage | undefined {
    const req = this.pending[0];
    if (!req || req.id !== page.id || req.offset !== page.offset || req.order !== page.order ||
        !Array.isArray(page.items) || page.items.length > 256 || page.offset + page.items.length > page.count)
      throw Error('Unexpected page');
    this.pending.shift();
    if (req.epoch !== this.epoch) return;
    this.pages.set(++revision, {page, path: req.path});
    return {...page, revision};
  }

  action(rev: number, command: Command, index: number, extended = false) {
    if (!Number.isSafeInteger(index)) return;
    if (command === 'sort') {
      if (this.order === index || (index !== 0 && index !== 1)) return;
      this.order = index;
      this.epoch++;
      this.pages.clear();
      this.issued.clear();
      this.request();
      return;
    }
    const entry = this.pages.get(rev);
    if (!entry) return;
    const {page, path} = entry;
    if (command === 'more') {
      const next = page.offset + page.items.length;
      if (next < page.count) this.request(page.id, next, path);
      return;
    }
    const item = page.items[index];
    if (!item) return;
    const parts = [...path, item.name];
    if (command === 'enter' && item.child && item.folder && !item.link) {
      this.request(item.child, 0, parts);
    } else if (command === 'menu' || command === 'reveal') {
      // Win32 trims trailing dots/spaces. Never redirect a shell action to
      // a different file, including a UTF-16 name rendered with replacements.
      if (parts.slice(1).some(p => !p || /[<>:"/\\|?*\x00-\x1f\uFFFD]|[. ]$/.test(p) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(p))) throw Error('Unsupported path');
      const file = path[0] + parts.slice(1).join("\\");
      if (file.length > 32700) throw Error('Path too long');
      const verb = command === "reveal" ? 2 : extended ? 1 : 0;
      this.send(`s ${page.id} ${page.offset + index} ${page.order} ${verb}\n`);
    }
  }
}
