import {mkdir,readFile,open,rename,unlink,stat} from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import lockfile from 'proper-lockfile';

export class AppError extends Error{constructor(status,message){super(message);this.status=status;}}
export const ID=/^[A-Za-z0-9_-]{16}$/;
export const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const digest=token=>createHash('sha256').update(token).digest();
export function cleanInput(input,origin){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new AppError(400,'Нужны название и ссылка.');
 const name=typeof input.name==='string'?input.name.trim():'';
 if(!name||name.length>80||/[\u0000-\u001f\u007f]/.test(name))throw new AppError(400,'Название: от 1 до 80 символов без переносов строк.');
 if(typeof input.url!=='string'||input.url.length>2048||/[\u0000-\u0020\u007f]/.test(input.url.trim()))throw new AppError(400,'Укажите полную ссылку http:// или https://, до 2048 символов.');
 let url;try{url=new URL(input.url.trim())}catch{throw new AppError(400,'Не удалось прочитать ссылку. Проверьте адрес.');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!url.hostname)throw new AppError(400,'Нужна ссылка http:// или https:// без логина и пароля.');
 if(url.origin===origin&&url.pathname.startsWith('/r/'))throw new AppError(400,'Укажите конечную страницу, а не другую ссылку этого QR-сервиса.');
 if(url.href.length>2048)throw new AppError(400,'Ссылка после преобразования длиннее 2048 символов.');
 return {name,url:url.href};
}
export function createStore({dir,origin,maxLinks=1000,createLimit=20,now=()=>Date.now()}){
 const file=path.join(dir,'links.json');const ready=mkdir(dir,{recursive:true});
 async function read(){await ready;let text;try{if((await stat(file)).size>4*1024*1024)throw Error('Storage exceeds size limit');text=await readFile(file,'utf8')}catch(e){if(e.code==='ENOENT')return {version:1,records:[],created:[]};throw e;}
  const data=JSON.parse(text);if(data.version!==1||!Array.isArray(data.records)||!Array.isArray(data.created)||data.records.length>maxLinks)throw Error('Invalid storage');
  if(data.records.some(r=>!r||!ID.test(r.id)||!/^[a-f0-9]{64}$/.test(r.tokenHash)||typeof r.enabled!=='boolean'||typeof r.url!=='string'||typeof r.name!=='string'))throw Error('Invalid record');return data;
 }
 async function write(data){const temp=path.join(dir,`.links-${process.pid}-${randomBytes(8).toString('hex')}.tmp`);let handle;try{handle=await open(temp,'wx',0o600);await handle.writeFile(JSON.stringify(data));await handle.sync();await handle.close();handle=null;await rename(temp,file);}finally{await handle?.close();await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e});}}
 async function mutate(fn){await ready;const release=await lockfile.lock(dir,{lockfilePath:path.join(dir,'.links.lock'),realpath:true,stale:10000,update:2000,retries:{retries:30,factor:1.15,minTimeout:15,maxTimeout:250}});try{const data=await read();const result=await fn(data);await write(data);return result;}finally{await release();}}
 const publicRecord=r=>({id:r.id,name:r.name,url:r.url,enabled:r.enabled,createdAt:r.createdAt,updatedAt:r.updatedAt,shortUrl:`${origin}/r/${r.id}`});
 function authorized(data,id,token){const row=data.records.find(r=>r.id===id);if(!row||!TOKEN.test(token||'')||!timingSafeEqual(Buffer.from(row.tokenHash,'hex'),digest(token)))throw new AppError(404,'Код не найден или ключ управления неверен.');return row;}
 return {
  async health(){await read();},
  async create(input){const clean=cleanInput(input,origin);return mutate(data=>{const time=now();data.created=data.created.filter(n=>Number.isFinite(n)&&n>time-60000);if(data.created.length>=createLimit)throw new AppError(429,'Слишком много новых кодов. Повторите через минуту.');if(data.records.length>=maxLinks)throw new AppError(503,'Лимит кодов сервиса достигнут. Создание временно недоступно.');let id;do{id=randomBytes(12).toString('base64url')}while(data.records.some(r=>r.id===id));const token=randomBytes(32).toString('base64url'),date=new Date(time).toISOString();const row={id,...clean,tokenHash:digest(token).toString('hex'),enabled:true,createdAt:date,updatedAt:date};data.records.push(row);data.created.push(time);return {record:publicRecord(row),token};});},
  async get(id,token){return publicRecord(authorized(await read(),id,token));},
  async update(id,token,input){return mutate(data=>{const row=authorized(data,id,token),clean=cleanInput(input,origin);if(typeof input.enabled!=='boolean')throw new AppError(400,'Укажите состояние ссылки.');Object.assign(row,clean,{enabled:input.enabled,updatedAt:new Date(now()).toISOString()});return {record:publicRecord(row)};});},
  async remove(id,token){return mutate(data=>{authorized(data,id,token);data.records=data.records.filter(r=>r.id!==id);return {deleted:true};});},
  async redirect(id){const row=(await read()).records.find(r=>r.id===id);if(!row)throw new AppError(404,'QR-код не найден.');if(!row.enabled)throw new AppError(410,'Владелец отключил эту ссылку.');return row.url;}
 };
}
