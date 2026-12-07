import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {webkit}=createRequire(import.meta.url)('playwright');
const root=resolve('.');
const server=createServer(async(req,res)=>{try{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!file.startsWith(root+'/')&&!file.startsWith(root+'\\'))return res.writeHead(403).end();
 const content=await readFile(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');res.end(content);
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await webkit.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844}}),page=await ctx.newPage();page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.getByRole('link',{name:'计划',exact:true}).click();
 const press='exercise_e062cb8d0cc989103f352d6f',db='exercise_cf337784f0fdae62ba92487f',row='exercise_3fbf83e9a396b981f596ada3';
 await page.locator('#plan-json').fill(JSON.stringify({name:'Crowded gym',exercises:[{exercise_id:press,target_sets:2,target_weight:60,weight_unit:'lb',target_reps:10},{exercise_id:row,target_sets:3}]}));
 await page.getByRole('button',{name:'校验并保存计划',exact:true}).click();await page.getByRole('heading',{name:'Crowded gym',exact:true}).waitFor();
 const snapshot=()=>page.evaluate(async()=>{const {openDatabase,readAll}=await import('./js/db.js');const d=await openDatabase(),r=await readAll(d);d.close();return r;});
 const start=async()=>{await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'Crowded gym',exact:true}).click();await page.getByRole('button',{name:'使用计划目标',exact:true}).click();await page.locator('legend').first().waitFor();};
 const select=async()=>{await page.getByRole('button',{name:'器械占用 · 推荐替代',exact:true}).first().click();await page.locator('#substitute-options').getByRole('button',{name:/Bench Press \(Dumbbell\)/}).click();};
 await start();await page.evaluate(()=>navigator.serviceWorker.ready);await ctx.setOffline(true);await select();await page.getByRole('button',{name:'仅本次替代',exact:true}).click();
 await page.getByRole('heading',{name:/Bench Press \(Dumbbell\)/}).waitFor();
 let s=await snapshot(),w=s.workouts.find(w=>w.status==='active');assert.equal(w.exercises[0].exercise_id,db);assert.equal(w.exercises[0].sets[0].weight,null);assert.equal(w.exercises[0].substitution.scope,'session');assert.equal(s.plan_versions.length,1);assert.equal(await page.locator('.plan-update').count(),0);
 await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('button',{name:'保存并结束训练',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
 await ctx.setOffline(false);await start();await select();await page.getByRole('button',{name:'同时设为今后默认动作',exact:true}).click();await page.getByRole('heading',{name:/Bench Press \(Dumbbell\)/}).waitFor();
 s=await snapshot();w=s.workouts.find(w=>w.status==='active');assert.equal(w.exercises[0].substitution.scope,'plan');assert.equal(s.plan_versions.length,2);const latest=s.plan_versions.find(v=>v.id===w.plan_sync_version_id);assert.equal(latest.exercises[0].exercise_id,db);assert.equal(latest.exercises[0].target_weight,undefined);assert.equal(latest.exercises[1].exercise_id,row);assert.equal(await page.locator('.plan-update').count(),0);
 await ctx.close();console.log('PASS: offline recommendations, temporary and independent permanent substitution');
}finally{await browser.close();await new Promise(r=>server.close(r));}
