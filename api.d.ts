interface Space {
  volumeId: string; spaceScope: 'volume' | 'reported' | 'caller' | 'unknown';
  total:number; free:number; reserved:number; pool:number; spaceInfo:boolean;
}
interface Volume extends Space {
  letter: string; kind: number; ready: boolean;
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
interface ProgressInfo extends Space {
  event: 'ready' | 'progress'; files: number; dirs: number; bytes: number; allocated: number;
  mode: 'directory' | 'layout'; layoutError: number; layoutMs: number; layoutRecords: number; layoutStage: string;
  timing?: {readUs:number; mergeUs:number; previewUs:number; rounds:number; parallel:number; fixed:boolean};
  ms: number; workers: number; links: number; errors: number;
  duplicates: number; estimates: number; missingIds: number; ntfs: boolean; preview: Preview[];
  denied:number; recovered:number; cloud:number; issues:{path:string;code:number}[];
}
type ViewPage = Page & {revision: number};
interface SearchRequest {
  request:number; text:string; mode:number; kind:number; sensitive:boolean; width:boolean; order:Order;
}
interface SearchResult {
  event:'search'; request:number; problem:string; matched:number; truncated:boolean;
  items:{path:string; kind:'file'|'dir'; allocatedBytes:number; logicalBytes:number; estimated:boolean}[];
}
type Update = ProgressInfo | SearchResult | {event: 'stale'} | ViewPage | {event: 'failure' | 'notice'; message: string};
type Command = 'enter' | 'more' | 'menu' | 'reveal' | 'sort';
interface ExplorerApi {
  drives(): Promise<Volume[]>;
  scan(letter: string, parallel?: number, layout?: boolean): void;
  stop(): void;
  watch(ids:number[]):void;
  search(query:SearchRequest):void;
  revealHit(request:number,index:number):void;
  action(revision: number, command: Command, index: number, extended?: boolean): void;
  onUpdate(handler: (value: Update) => void): void;
}
interface Window { chrome:{webview:WebViewPort} }
