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
 const ctx=await browser.newContext({viewport:{width:390,height:844}}),page=await ctx.newPage();
 let dialogMode='accept';page.on('dialog',d=>dialogMode==='dismiss'&&d.type()==='confirm'?d.dismiss():d.accept());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 // One real finished workout, cloned into a list long enough to scroll.
 await page.getByRole('button',{name:'空白训练',exact:true}).click();
 await page.getByRole('button',{name:'添加动作',exact:true}).click();await page.locator('#picker-query').fill('Squat');await page.locator('#picker-results button[data-exercise-id="squat"]').click();
 await page.locator('[data-field="weight"]').fill('100');await page.locator('[data-field="reps"]').fill('5');await page.getByRole('button',{name:'确认完成',exact:true}).click();await page.getByText('✓ 已完成',{exact:false}).waitFor();
 await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'保存并结束训练',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 await page.evaluate(async()=>{
  const {openDatabase,readAll,writeAll}=await import('./js/db.js');const db=await openDatabase(),all=await readAll(db);
  const base=all.workouts[0],copies=[];
  for(let i=1;i<=15;i++){const w=structuredClone(base);w.id=crypto.randomUUID();w.name='训练 '+i;w.started_at=new Date(Date.parse(base.started_at)-i*86400000).toISOString();w.ended_at=w.started_at;for(const e of w.exercises){e.id=crypto.randomUUID();for(const s of e.sets){s.id=crypto.randomUUID();s.completed_at=w.started_at;}}copies.push(w);}
  await writeAll(db,{workouts:copies});db.close();
 });
 await page.reload();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 const y=()=>page.evaluate(()=>Math.round(window.scrollY));
 const near=async(expected,message)=>{const actual=await y();assert.ok(Math.abs(actual-expected)<=2,`${message}: scrollY ${actual}, expected ${expected}`);};
 const card=page.locator('.history-item').filter({hasText:'训练 10'});
 await card.scrollIntoViewIfNeeded();await page.evaluate(()=>window.scrollBy(0,40));await page.waitForTimeout(50);
 const listY=await y();assert.ok(listY>300,'list must be scrolled for the test to mean anything');
 // A record opens at its top, not at the list's offset.
 await card.locator('h3 a').click();await page.waitForURL(/#workout\//);await page.getByRole('button',{name:'返回历史',exact:true}).waitFor();
 await near(0,'opened record');
 // The in-page button returns to the same place in the list, even from the bottom of the record.
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(50);
 await page.getByRole('button',{name:'返回历史',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 await near(listY,'返回历史 button');
 // The back gesture (history.back) does the same.
 await card.locator('h3 a').click();await page.waitForURL(/#workout\//);await page.getByRole('button',{name:'返回历史',exact:true}).waitFor();await near(0,'reopened record');
 await page.evaluate(()=>window.scrollTo(0,300));await page.waitForTimeout(50);
 await page.goBack();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 await near(listY,'back gesture');
 // Cancelling "leave with unsaved changes" keeps the record where it was.
 await card.locator('h3 a').click();await page.waitForURL(/#workout\//);
 await page.locator('[data-field="reps"]').fill('6');await page.getByRole('region',{name:'历史记录修改'}).waitFor();
 await page.evaluate(()=>window.scrollTo(0,200));await page.waitForTimeout(50);const recordY=await y();
 dialogMode='dismiss';await page.getByRole('link',{name:'首页',exact:true}).click();await page.waitForURL(/#workout\//);await page.waitForTimeout(100);
 await near(recordY,'cancelled leave');
 dialogMode='accept';await page.getByRole('button',{name:'返回历史',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 await near(listY,'return after discarding');
 // A reload (also how an app update is applied) comes back to the same place.
 await page.reload();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 await near(listY,'after reload');
 // A filtered list stays filtered after visiting a record.
 const day=await page.evaluate(()=>document.querySelectorAll('.history-item')[3].querySelector('p').textContent.slice(0,10));
 // The filter panel is collapsed by default and states what is shown; filters apply on change.
 assert.equal(await page.locator('#history-filter').evaluate(d=>d.open),false);
 assert.equal(await page.locator('#filter-state').textContent(),'全部记录');
 assert.equal(await page.locator('#history-count').textContent(),'共 16 次');
 assert.equal(await page.getByRole('button',{name:'清除筛选',exact:true}).isVisible(),false);
 await page.locator('#history-filter > summary').click();
 await page.locator('#from').fill(day);await page.locator('#to').fill(day);await page.locator('#to').press('Tab');
 await page.waitForFunction(expected=>document.querySelector('#filter-state').textContent===expected,day);
 const filtered=await page.locator('.history-item').count();assert.ok(filtered>=1&&filtered<16);
 assert.equal(await page.locator('#filter-state').textContent(),day);
 assert.equal(await page.locator('#history-count').textContent(),`${filtered} / 16 次`);
 await page.locator('.history-item h3 a').first().click();await page.waitForURL(/#workout\//);
 await page.goBack();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 assert.equal(await page.locator('#from').inputValue(),day);assert.equal(await page.locator('.history-item').count(),filtered);
 assert.equal(await page.locator('#history-filter').evaluate(d=>d.open),true,'panel stays open after returning');
 await page.getByRole('button',{name:'清除筛选',exact:true}).click();
 assert.equal(await page.locator('.history-item').count(),16);
 assert.equal(await page.locator('#filter-state').textContent(),'全部记录');
 assert.equal(await page.locator('#from').inputValue(),'');
 assert.equal(await page.getByRole('button',{name:'清除筛选',exact:true}).isVisible(),false);
 if(errors.length)throw new Error(errors.join('\n'));
 console.log('PASS: record opens at top, return button and back gesture restore list position, cancelled leave keeps position, reload restores, filter panel state and summary, filters persist and clear');
 await ctx.close();
}finally{await browser.close();server.close();}
