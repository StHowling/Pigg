import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const playwright=createRequire(import.meta.url)('playwright');
const engine=process.env.TEST_BROWSER||'chromium';
const root=resolve('.');
const server=createServer(async(req,res)=>{try{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!file.startsWith(root+'/')&&!file.startsWith(root+'\\'))return res.writeHead(403).end();
 const content=await readFile(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');res.end(content);
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await playwright[engine].launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844}}),page=await ctx.newPage();page.on('dialog',d=>d.accept());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.getByRole('button',{name:'空白训练',exact:true}).click();
 const add=async query=>{const before=await page.locator('#view article').count();await page.getByRole('button',{name:'添加动作',exact:true}).click();await page.locator('#picker-query').fill(query);await page.locator('#picker-results button').first().click();await page.waitForFunction(n=>document.querySelectorAll('#view article').length===n+1,before);};
 const stored=()=>page.evaluate(async()=>{const {openDatabase,readAll}=await import('./js/db.js');const db=await openDatabase(),all=await readAll(db);db.close();return all.workouts.find(w=>w.status==='active').exercises;});
 const saved=()=>page.waitForFunction(()=>document.querySelector('#status').textContent==='已保存');
 // Cardio time is typed as mm:ss and stored as seconds.
 await add('跑步机');
 const clock=page.getByLabel('时长 mm:ss');
 await clock.fill('25:30');await saved();
 assert.equal((await stored())[0].sets[0].duration_seconds,1530);
 await clock.fill('30');await saved();await page.getByLabel('距离 m').focus();
 assert.equal(await clock.inputValue(),'30:00','bare minutes are shown back in mm:ss');
 assert.equal((await stored())[0].sets[0].duration_seconds,1800);
 await clock.fill('25:');await page.getByLabel('距离 m').focus();
 await page.getByRole('alert').filter({hasText:'分:秒'}).waitFor();
 assert.equal(await clock.inputValue(),'30:00');
 assert.equal((await stored())[0].sets[0].duration_seconds,1800);
 assert.equal(await page.locator('.count-rule').count(),0,'cardio has no left/right counting rule');
 // Free weights record one implement; other loads keep the plain label.
 await add('哑铃卧推');
 await page.getByText('单只重量 lb',{exact:true}).waitFor();
 await add('杠铃卧推');
 const barbell=page.locator('#view article').filter({has:page.getByRole('heading',{name:/杠铃卧推/})});
 assert.equal(await barbell.getByText('重量 lb',{exact:true}).count(),1);
 assert.equal(await barbell.getByText('单只重量 lb',{exact:true}).count(),0);
 if(errors.length)throw new Error(errors.join('\n'));
 console.log('PASS: cardio mm:ss entry, bare minutes, invalid restore, single-implement weight label');
 await ctx.close();
}finally{await browser.close();server.close();}
