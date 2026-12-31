import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {AppError,ID,createStore} from './store.js';
const here=path.dirname(fileURLToPath(import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8','.csv':'text/csv; charset=utf-8','.json':'application/json; charset=utf-8','.xml':'application/xml; charset=utf-8','.png':'image/png'};
function send(res,status,value,type='application/json; charset=utf-8'){res.writeHead(status,{'Content-Type':type});res.end(type.startsWith('application/json')?JSON.stringify(value):value);}
async function body(req){if(!String(req.headers['content-type']||'').startsWith('application/json'))throw new AppError(415,'Нужен формат JSON.');if(Number(req.headers['content-length'])>8192)throw new AppError(413,'Запрос слишком большой.');return new Promise((resolve,reject)=>{const chunks=[];let bytes=0,done=false;req.on('data',chunk=>{bytes+=chunk.length;if(bytes>8192){if(!done){done=true;reject(new AppError(413,'Запрос слишком большой.'));}return;}chunks.push(chunk);});req.on('end',()=>{if(done)return;try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{reject(new AppError(400,'Не удалось прочитать JSON.'));}});req.on('error',()=>reject(new AppError(400,'Не удалось прочитать запрос.')));});}
export function createApp({origin=process.env.PUBLIC_ORIGIN||'http://localhost:5194',dir=process.env.DATA_DIR||path.join(here,'data'),dist=path.join(here,'dist'),maxLinks=1000,createLimit=20}={}){
 const originURL=new URL(origin);if(originURL.origin!==origin||!['https:','http:'].includes(originURL.protocol))throw Error('PUBLIC_ORIGIN must be an HTTP(S) origin without trailing slash');
 const store=createStore({dir,origin,maxLinks,createLimit});
 const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'self'; object-src 'none'");res.setHeader('Cache-Control','no-store');
  let pathname;try{pathname=new URL(req.url,'http://localhost').pathname;
   if(pathname==='/health'&&req.method==='GET'){await store.health();return send(res,200,{ok:true});}
   if(pathname.startsWith('/api/')){
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    if(['POST','PATCH','DELETE'].includes(req.method)&&(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'))throw new AppError(403,'Запрос разрешён только со страницы сервиса.');
    if(pathname==='/api/links'&&req.method==='POST')return send(res,201,await store.create(await body(req)));
    const match=pathname.match(/^\/api\/links\/([A-Za-z0-9_-]{16})$/);if(!match)throw new AppError(404,'Адрес API не найден.');
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    if(req.method==='GET')return send(res,200,{record:await store.get(match[1],token)});
    if(req.method==='PATCH')return send(res,200,await store.update(match[1],token,await body(req)));
    if(req.method==='DELETE')return send(res,200,await store.remove(match[1],token));
    throw new AppError(405,'Метод не поддерживается.');
   }
   if(pathname.startsWith('/r/')){res.setHeader('X-Robots-Tag','noindex, nofollow');if(!['GET','HEAD'].includes(req.method))throw new AppError(405,'Метод не поддерживается.');const id=pathname.slice(3);if(!ID.test(id))throw new AppError(404,'QR-код не найден.');const url=await store.redirect(id);res.writeHead(302,{Location:url});return res.end();}
   if(!['GET','HEAD'].includes(req.method))throw new AppError(405,'Метод не поддерживается.');
   if((pathname==='/blog'||pathname.startsWith('/blog/'))&&!pathname.endsWith('/')&&!path.extname(pathname)){res.writeHead(301,{Location:pathname+'/'});return res.end();}
   const asset=pathname==='/'?'index.html':decodeURIComponent(pathname).slice(1)+(pathname.endsWith('/')?'index.html':'');const filename=path.resolve(dist,asset);if(!filename.startsWith(path.resolve(dist)+path.sep))throw new AppError(404,'Страница не найдена.');
   let data;try{data=await readFile(filename)}catch{throw new AppError(404,'Страница не найдена.');}if(pathname==='/advert.html'){res.setHeader('X-Frame-Options','SAMEORIGIN');res.setHeader('Content-Security-Policy',"frame-ancestors 'self'; base-uri 'none'; object-src 'none'");}if(pathname.startsWith('/assets/'))res.setHeader('Cache-Control','public, max-age=31536000, immutable');send(res,200,req.method==='HEAD'?'':data,types[path.extname(filename)]||'application/octet-stream');
  }catch(e){const status=e instanceof AppError?e.status:500;const message=e instanceof AppError?e.message:'Не удалось сохранить или прочитать данные. Повторите позже.';if(pathname?.startsWith('/r/'))send(res,status,`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>QR-ссылка недоступна</title><body style="font:18px system-ui;max-width:640px;margin:64px auto;padding:24px"><h1>Ссылка недоступна</h1><p>${message}</p><a href="/">Динамические QR-коды</a></body></html>`,'text/html; charset=utf-8');else send(res,status,{error:message});}
 });server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=5000;
 return server;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){const server=createApp();server.listen(Number(process.env.PORT)||5194,'0.0.0.0',()=>console.log('Dynamic QR server ready'));}
