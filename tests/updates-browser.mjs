import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {webkit}=createRequire(import.meta.url)('playwright');
let revision=0;
const root=resolve('.');
const server=createServer(async(req,res)=>{try{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!file.startsWith(root+'/')&&!file.startsWith(root+'\\')){res.writeHead(403).end();return;}
 let content=await readFile(file);
 if(revision===0 && extname(file)==='.html')content=Buffer.from(content.toString().replace('<aside id="updates" aria-label="应用更新"></aside>',''));
 if(pathname==='/sw.js')content=Buffer.from(content.toString().replace('lifelog-v15',`lifelog-v15-update-test-${revision}`));
 if(pathname==='/js/updates.js')content=Buffer.from(content.toString().replace('0.1.15',`0.1.15-test-${revision}`));
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');res.end(content);
}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();page.on('dialog',dialog=>dialog.accept());
 await page.goto(`http://127.0.0.1:${server.address().port}/update.html`);
 await page.getByRole('button',{name:'空白训练',exact:true}).click();await page.getByRole('button',{name:'添加动作',exact:true}).click();await page.locator('#picker-results button').first().click();
 await page.locator('[data-field="weight"]').fill('90');await page.locator('[data-field="reps"]').fill('10');await page.getByRole('button',{name:'2',exact:true}).click();await page.getByRole('button',{name:'确认完成',exact:true}).click();await page.getByText('✓ 已完成',{exact:false}).waitFor();await page.locator('#rest-toggle').click();await page.waitForFunction(()=>document.querySelector('#rest-toggle')?.textContent==='继续');
 await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.getByRole('link',{name:'数据',exact:true}).click();assert.equal(await page.locator('#exercise-library').getAttribute('open'),null);
 const draft='{"goals":"unsaved draft"}';await page.locator('#profile').fill(draft);
 const snapshot=()=>page.evaluate(async()=>{const {openDatabase,readAll}=await import('./js/db.js');const db=await openDatabase();const result=await readAll(db);db.close();return result;});
 const before=await snapshot();
 revision=1;
 await page.getByRole('button',{name:'检查更新',exact:true}).click();await page.getByRole('button',{name:'使用新版本',exact:true}).waitFor();
 assert.ok((await page.locator('#updates').innerText()).includes('test-0'),'page must not automatically reload during workout');
 await page.getByRole('button',{name:'使用新版本',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#updates')?.textContent.includes('test-1'));
 await page.waitForFunction(expected=>document.querySelector('#profile').value===expected,draft);assert.deepEqual(await snapshot(),before);assert.equal(await page.locator('#profile').inputValue(),draft);
 await context.setOffline(true);await page.getByRole('button',{name:'检查更新',exact:true}).click();await page.getByRole('alert').filter({hasText:'当前离线'}).waitFor();
 await page.reload();await page.getByRole('button',{name:'完整备份',exact:true}).waitFor();assert.deepEqual(await snapshot(),before);
 await context.setOffline(false);revision=2;await page.goto(`http://127.0.0.1:${server.address().port}/update.html`);await page.waitForFunction(()=>document.querySelector('#updates')?.textContent.includes('test-2'));assert.deepEqual(await snapshot(),before);
 console.log('PASS: recovery update page, detected update, no forced workout reload, explicit activation, draft restoration, unchanged IndexedDB, offline update message and restart, collapsed catalog');
 await context.close();
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
