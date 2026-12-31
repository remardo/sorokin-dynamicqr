import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApp} from '../server.js';
test('static blog directories, canonical redirects, downloads and missing pages',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'qr-blog-test-')),dist=path.join(dir,'dist');
 await mkdir(path.join(dist,'blog','example'),{recursive:true});await mkdir(path.join(dist,'blog','downloads'),{recursive:true});
 await writeFile(path.join(dist,'blog','index.html'),'<h1>Блог</h1>');await writeFile(path.join(dist,'blog','example','index.html'),'<h1>Статья</h1>');await writeFile(path.join(dist,'blog','downloads','sample.csv'),'name;url\nExample;https://example.com\n');
 const server=createApp({origin:'https://qr.example.test',dir:path.join(dir,'data'),dist});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));const resolved=path.resolve(dir);assert(resolved.startsWith(path.resolve(tmpdir())+path.sep)&&path.basename(resolved).startsWith('qr-blog-test-'));await rm(resolved,{recursive:true,force:true});});
 const url='http://127.0.0.1:'+server.address().port;
 for(const p of ['/blog/','/blog/example/']){const r=await fetch(url+p);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/text\/html/);assert.match(await r.text(),/<h1>/);}
 const redirect=await fetch(url+'/blog/example',{redirect:'manual'});assert.equal(redirect.status,301);assert.equal(redirect.headers.get('location'),'/blog/example/');
 const csv=await fetch(url+'/blog/downloads/sample.csv');assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);
 assert.equal((await fetch(url+'/blog/missing/')).status,404);assert.equal((await fetch(url+'/missing')).status,404);assert.equal((await fetch(url+'/blog/example/',{method:'HEAD'})).status,200);
});
