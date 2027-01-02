import {DirectoryBrowser} from './browser.js';

// One string channel, scoped to the local WebView origin by the window host.
// The native side receives only a drive letter and numeric fields (including search UTF-16 units).
export function connect(port: WebViewPort): ExplorerApi {
  let serial = 0;
  let browser: DirectoryBrowser | undefined;
  let callback: (data:Update) => void = () => {};
  let query: {resolve:(v:Volume[])=>void; reject:(e:Error)=>void} | undefined;
  let drive = '';
  const send = (msg:string) => port.postMessage(msg.trim());
  port.addEventListener('message',({data}) => {
    if (typeof data !== 'string') return;
    const i = data.indexOf(':');
    if (i < 1) return;
    const session = Number(data.slice(0,i));
    if (session && session !== serial) return;
    try {
      const message = JSON.parse(data.slice(i+1));
      if (!session) {
        if (Array.isArray(message)) query?.resolve(message);
        else query?.reject(Error('Drive enumeration failed'));
        query = undefined;
        return;
      }
      if (message.event === 'page') {
        const page = browser?.accept(message);
        if (page) callback(page);
      } else {
        if (message.event === 'ready') {
          browser = new DirectoryBrowser(drive,send);
          browser.request();
        }
        if (message.event === 'failure') browser = undefined;
        callback(message);
      }
    } catch {
      if (!session) {query?.reject(Error('Invalid drives')); query=undefined; return;}
      browser = undefined;
      send('stop');
      callback({event:'failure',message:'走査結果の読み取りに失敗しました。'});
    }
  });
  return {
    drives: () => new Promise((resolve,reject) => {query={resolve,reject}; send('drives');}),
    scan: (letter, parallel = 0, layout = false) => {
      if (!/^[A-Z]$/.test(letter)) return;
      if (!Number.isInteger(parallel) || parallel < 0 || parallel > 64) return;
      drive=letter; browser=undefined;
      send(`${layout ? 'bulk' : 'scan'} ${letter} ${++serial}${parallel ? ` ${parallel}` : ''}`);
    },
    stop: () => {serial++; browser=undefined; send('stop');},
    watch: ids => {if (!browser) send(`w 0 ${ids.join(' ')}`);},
    search: ({request,mode,kind,sensitive,width,order,text}) => {
      if (!browser || !text.length || text.length > 256) return;
      const units = Array.from({length:text.length},(_,i)=>text.charCodeAt(i));
      send(`q ${request} ${mode} ${kind} ${+sensitive} ${+width} ${order} ${units.join(' ')}`);
    },
    revealHit: (request,index) => {
      if (browser && Number.isSafeInteger(request) && Number.isSafeInteger(index)) send(`h ${request} ${index}`);
    },
    action: (...args) => {
      try {browser?.action(...args);}
      catch {callback({event:'notice',message:'この名前またはパスはシェルで安全に扱えません。'});}
    },
    onUpdate: handler => {callback=handler;},
  };
}
