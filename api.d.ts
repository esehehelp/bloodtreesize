interface Volume {
  letter: string; kind: number; total: number; free: number; ready: boolean;
}
interface Item {
  name: string; size: number; allocated: number; folder: boolean; link: boolean;
  child: number; files: number; dirs: number; error: number; errors: number;
  modified: number; duplicate: boolean; estimated: boolean;
}
type Order = 0 | 1;
interface Page {
  event: 'page'; id: number; offset: number; count: number; size: number;
  allocated: number; files: number; dirs: number; error: number; items: Item[]; order: Order;
}
interface Preview {id:number; count:number; items:Item[]}
interface WebViewPort {
  postMessage(text:string):void;
  addEventListener(type:"message", callback:(event:{data:string})=>void):void;
}
interface ProgressInfo {
  event: 'ready' | 'progress'; files: number; dirs: number; bytes: number; allocated: number;
  ms: number; workers: number; links: number; errors: number; total: number; free: number;
  duplicates: number; estimates: number; missingIds: number; ntfs: boolean; preview: Preview[];
  reserved:number; pool:number; spaceInfo:boolean;
  denied:number; recovered:number; cloud:number; issues:{path:string;code:number}[];
}
type ViewPage = Page & {revision: number};
type Update = ProgressInfo | ViewPage | {event: 'failure' | 'notice'; message: string};
type Command = 'enter' | 'more' | 'menu' | 'reveal' | 'sort';
interface ExplorerApi {
  drives(): Promise<Volume[]>;
  scan(letter: string): void;
  stop(): void;
  watch(ids:number[]):void;
  action(revision: number, command: Command, index: number, extended?: boolean): void;
  onUpdate(handler: (value: Update) => void): void;
}
interface Window { chrome:{webview:WebViewPort} }
