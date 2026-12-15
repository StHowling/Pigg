import {isDeepStrictEqual} from 'node:util';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const playwright = require('playwright');
const engine = process.env.TEST_BROWSER || 'chromium';
const root = resolve('.');
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!path.startsWith(root + '/') && !path.startsWith(root + '\\')) {
      res.writeHead(403);
      res.end();
      return;
    }
    const body = await readFile(path);
    res.setHeader('Content-Type', {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.svg': 'image/svg+xml'
    }[extname(path)] || 'application/octet-stream');
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
// iOS Safari zooms the page when focusing a form control whose text is smaller than 16px.
const smallFields = page => page.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]),select,textarea')].filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.dataset.field || e.tagName));
const browser = await playwright[engine].launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
});
try {
  const context = await browser.newContext({
      viewport: {
        width: 390,
        height: 844
      }
    }),
    page = await context.newPage(),
    errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.env.TEST_BASE_URL || `http://127.0.0.1:${server.address().port}`);
  await page.getByRole('button', {
    name: '空白训练',
    exact: true
  }).waitFor();
  await page.getByRole('button', {
    name: '空白训练',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '添加动作',
    exact: true
  }).click();
  await page.locator('#picker-results button').first().click();
  await page.locator('[data-field="weight"]').fill('90');
  await page.locator('[data-field="reps"]').fill('10');
  await page.getByRole('button', {
    name: '2',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '确认完成',
    exact: true
  }).click();
  await page.getByText('✓ 已完成', {
    exact: false
  }).waitFor();
  assert.deepEqual(await smallFields(page), [], 'workout form controls must be at least 16px');
  await page.reload();
  await page.getByText('✓ 已完成', {
    exact: false
  }).waitFor();
  const width = await page.evaluate(() => ({
    width: innerWidth,
    scroll: document.documentElement.scrollWidth
  }));
  if (width.scroll > width.width) throw new Error('horizontal overflow');
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', {
    name: '结束训练',
    exact: true
  }).click();
  await page.getByRole('dialog').getByRole('button',{name:'保存并结束训练',exact:true}).click();
  await page.getByRole('heading', {
    name: '训练历史'
  }).waitFor();
  // History edits are a draft: nothing is stored until saved, and discarding rolls back.
  const storedReps = () => page.evaluate(async () => {
    const {openDatabase, readAll} = await import('./js/db.js');
    const db = await openDatabase(), all = await readAll(db);
    db.close();
    return all.workouts.find(w => w.status === 'finished').exercises[0].sets[0].reps;
  });
  // Tapping the card title (not only the small button) opens the record.
  await page.locator('.history-item h3 a').first().click();
  await page.waitForURL(/#workout\//);
  await page.locator('[data-field="reps"]').fill('11');
  await page.getByRole('region', {name: '历史记录修改'}).waitFor();
  assert.equal(await storedReps(), 10, 'history edits must not be written before saving');
  await page.getByRole('button', {name: '放弃修改', exact: true}).click();
  await page.getByRole('region', {name: '历史记录修改'}).waitFor({state: 'hidden'});
  assert.equal(await page.locator('[data-field="reps"]').inputValue(), '10');
  // Clearing a confirmed value keeps the set confirmed and restores the value on blur.
  await page.locator('[data-field="reps"]').fill('');
  await page.locator('#notes').focus();
  await page.getByRole('alert').filter({hasText: '已恢复原值'}).waitFor();
  assert.equal(await page.locator('[data-field="reps"]').inputValue(), '10');
  await page.getByText('✓ 已完成', {exact: false}).waitFor();
  // A finished workout can be exported on its own.
  const singleEvent = page.waitForEvent('download');
  await page.getByRole('button', {name: '导出本次分析数据', exact: true}).click();
  const oneWorkout = JSON.parse(await readFile(await (await singleEvent).path(), 'utf8'));
  assert.equal(oneWorkout.type, 'analysis');
  assert.equal(oneWorkout.data.workouts.length, 1);
  assert.equal(oneWorkout.data.profile.length, 1);
  await page.locator('[data-field="reps"]').fill('11');
  await page.getByRole('button', {name: '保存修改', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存修改');
  assert.equal(await storedReps(), 11);
  await page.reload();
  await page.getByText('✓ 已完成', {
    exact: false
  }).waitFor();
  assert.equal(await page.locator('[data-field="reps"]').inputValue(), '11');
  // A backfill stays a draft: leaving it adds nothing; saving adds exactly one record.
  const workoutCount = () => page.evaluate(async () => {
    const {openDatabase, readAll} = await import('./js/db.js');
    const db = await openDatabase(), all = await readAll(db);
    db.close();
    return all.workouts.length;
  });
  const countBefore = await workoutCount();
  await page.getByRole('button', {name: '返回历史', exact: true}).click();
  await page.getByRole('button', {name: '补录训练', exact: true}).click();
  await page.getByText('补录训练尚未保存', {exact: true}).waitFor();
  await page.getByRole('link', {name: '首页', exact: true}).click();
  await page.getByRole('heading', {name: '开始训练'}).waitFor();
  assert.equal(await workoutCount(), countBefore);
  await page.getByRole('link', {name: '历史', exact: true}).click();
  await page.getByRole('button', {name: '补录训练', exact: true}).click();
  await page.getByRole('button', {name: '保存修改', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存修改');
  assert.equal(await workoutCount(), countBefore + 1);
  await page.getByRole('button', {name: '返回历史', exact: true}).click();
  await page.locator('.history-item').filter({hasText: '补录训练'}).getByRole('button', {name: '删除', exact: true}).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  assert.equal(await workoutCount(), countBefore);
  // The long catalog is folded by default and can be expanded without hiding data actions.
  // Import the documented example twice: the second import must be idempotent.
  const example = await readFile(new URL('../examples/training_plan.json', import.meta.url), 'utf8');
  await page.getByRole('link', {
    name: '数据',
    exact: true
  }).click();
  for (let i = 0; i < 2; i++) {
    await page.locator('#json').fill(example);
    await page.getByRole('button', {
      name: '合并导入',
      exact: true
    }).click();
    await page.locator('#json').filter({
      hasText: ''
    }).waitFor();
    await page.waitForFunction(() => document.querySelector('#json').value === '');
  }
  const snapshot = () => page.evaluate(async () => {
    const {
      openDatabase,
      readAll
    } = await import('./js/db.js');
    const db = await openDatabase();
    const data = await readAll(db);
    db.close();
    return data;
  });
  const imported = await snapshot();
  assert.equal(imported.plan_versions.length, 2);
  // Imported names and IDs remain inert text, including inside attributes.
 const hostile=JSON.parse(example);hostile.data.plans=[];hostile.data.plan_versions=[];hostile.data.exercises=[{id:'"><img src=x onerror="window.__xss=1">',name:'<script>window.__xss=1</script>',tracking_type:'duration',laterality:'bilateral'}];
 await page.locator('#json').fill(JSON.stringify(hostile));await page.getByRole('button',{name:'合并导入',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#json').value==='');assert.equal(await page.evaluate(()=>window.__xss),undefined);assert.equal(await page.locator('img').count(),0);
 assert.equal(await page.locator('#exercise-library').getAttribute('open'), null);
  assert.equal(await page.locator('#exercise-search').isVisible(), false);
  assert.equal(await page.getByRole('button',{name:'完整备份',exact:true}).isVisible(),true);
  assert.deepEqual(await smallFields(page), [], 'data form controls must be at least 16px');
  // A failed multi-store transaction must preserve its prior contents.
  const atomic = await page.evaluate(async () => {
    const {
      openDatabase,
      readAll,
      writeAll
    } = await import('./js/db.js');
    const db = await openDatabase('lifelog-transaction-test');
    const original = {
      profile: [{
        id: 'p',
        weight_unit: 'lb'
      }]
    };
    await writeAll(db, original, true);
    let failed = false;
    try {
      await writeAll(db, {
        profile: [{
          id: 'new'
        }],
        exercises: [{
          id: 'bad',
          fn: () => {}
        }]
      }, true);
    } catch {
      failed = true;
    }
    const result = await readAll(db);
    db.close();
    indexedDB.deleteDatabase('lifelog-transaction-test');
    return {
      failed,
      result
    };
  });
  assert.equal(atomic.failed, true);
  assert.equal(atomic.result.profile[0].id, 'p');
  // A second editor must be refused, and opening it must not change records.
  const second = await context.newPage();
  await second.goto(page.url());
  await second.getByRole('alert').filter({
    hasText: '另一个标签页'
  }).waitFor();
  await second.close();
  // First installation becomes controlling on reload. Cached resources must serve an offline start.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.getByRole('heading', {
    name: '数据',
    exact: true
  }).waitFor();
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', {
    name: '数据',
    exact: true
  }).waitFor();
  await page.getByRole('link', {
    name: '首页',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: 'Day A',
    exact: true
  }).click();
  await page.getByRole('button',{name:'继承上次表现',exact:true}).click();
  await page.locator('legend').first().waitFor();
  await context.setOffline(false);
  // Download and restore a full backup including an active workout.
  await page.getByRole('link', {
    name: '数据',
    exact: true
  }).click();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', {
    name: '完整备份',
    exact: true
  }).click();
  const backupDownload = await downloadEvent;
  await page.waitForFunction(()=>document.querySelector('#view').textContent.includes('最近发起备份：')&&!document.querySelector('#view').textContent.includes('最近发起备份：尚未备份'));
  const backup = JSON.parse(await readFile(await backupDownload.path(), 'utf8'));
  await page.locator('#json').fill(JSON.stringify(backup));
  await page.getByRole('button', {
    name: '完整替换恢复',
    exact: true
  }).click();
  await page.waitForFunction(() => document.querySelector('#json').value === '');
  const restored = await snapshot();
  assert.deepEqual(restored, backup.data);
  // Malformed input must leave the persisted database untouched.
  await page.locator('#json').fill('{bad json');
  await page.getByRole('button', {
    name: '合并导入',
    exact: true
  }).click();
  await page.getByRole('alert').filter({
    hasText: /JSON|property/i
  }).waitFor();
  assert.deepEqual(await snapshot(), restored);
  await page.getByRole('link', {
    name: '首页',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: /恢复/
  }).click();
  await page.locator('legend').first().waitFor();
  await mkdir('test-results', {
    recursive: true
  });
  await page.screenshot({
    path: 'test-results/mobile-workout.png',
    fullPage: true
  });
  if (process.env.PRIVATE_HISTORY_FILE) {
    if (process.env.TEST_BASE_URL) throw new Error('Private history validation must use the local test server');
    const history = await readFile(process.env.PRIVATE_HISTORY_FILE,'utf8');
    const payload = JSON.parse(history);
    await page.getByRole('link',{name:'数据',exact:true}).click();
    assert.equal(await page.locator('#exercise-library').getAttribute('open'),null);await page.locator('#exercise-library > summary').click();await page.locator('#exercise-search').fill('划船');
    assert.ok(await page.locator('#exercise-list > p:visible').count() >= 3);
    for(let i=0;i<2;i++) {await page.locator('#file').setInputFiles(process.env.PRIVATE_HISTORY_FILE);await page.waitForFunction(()=>document.querySelector('#json').value.length>10000);await page.getByRole('button',{name:'合并导入',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#json').value==='');}
    const actual=await snapshot();
    for(const workout of payload.data.workouts)assert.ok(isDeepStrictEqual(actual.workouts.find(w=>w.id===workout.id),workout),'Imported history observations changed');
    console.log('PASS: private history imported twice without duplication or changed observations');
  }
  // Plan page accepts real file selection for both exchange packages and a single plan.
  await page.getByRole('link',{name:'计划',exact:true}).click();
  await page.locator('#plan-file').setInputFiles({name:'plans.json',mimeType:'application/json',buffer:Buffer.from(example)});
  await page.waitForFunction(()=>document.querySelector('#plan-json').value.includes('schema_version'));
  await page.getByRole('button',{name:'校验并保存计划',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#plan-json').value==='');
  const single={name:'Uploaded single plan',exercises:[{exercise_id:'squat',target_sets:2}]};
  await page.locator('#plan-file').setInputFiles({name:'single.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(single))});
  await page.waitForFunction(()=>document.querySelector('#plan-json').value.includes('Uploaded single plan'));
  await page.getByRole('button',{name:'校验并保存计划',exact:true}).click();await page.getByRole('heading',{name:'Uploaded single plan',exact:true}).waitFor();
  const beforeInvalid=await snapshot();await page.locator('#plan-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{bad json')});await page.waitForFunction(()=>document.querySelector('#plan-json').value==='{bad json');await page.getByRole('button',{name:'校验并保存计划',exact:true}).click();await page.getByRole('alert').filter({hasText:/JSON|property/i}).waitFor();assert.deepEqual(await snapshot(),beforeInvalid);
  console.log('PASS: plan file upload, single object, exchange package, invalid file preservation');
  // Make a known prior performance, then choose both prefill modes through the UI.
  await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('heading',{name:'开始训练'}).waitFor();await page.getByRole('button',{name:/恢复/}).click();
  await page.locator('[data-field="weight"]').first().fill('200');await page.locator('[data-field="reps"]').first().fill('10');await page.getByRole('button',{name:'确认完成',exact:true}).first().click();await page.getByText('✓ 已完成',{exact:false}).first().waitFor();await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'保存并结束训练',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
  await page.getByRole('link',{name:'计划',exact:true}).click();await page.locator('article').filter({has:page.getByRole('heading',{name:'Day A',exact:true})}).getByRole('button',{name:'编辑 JSON',exact:true}).click();
  const revised=JSON.parse(await page.locator('#plan-json').inputValue());Object.assign(revised.exercises[0],{target_weight:90,weight_unit:'lb',target_reps:8});await page.locator('#plan-json').fill(JSON.stringify(revised));await page.getByRole('button',{name:'校验并保存计划',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#plan-json').value==='');
  await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();assert.equal((await snapshot()).workouts.filter(w=>w.status==='active').length,0);
  await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('button',{name:'使用计划目标',exact:true}).click();await page.locator('legend').first().waitFor();assert.equal(await page.locator('[data-field="weight"]').first().inputValue(),'90');assert.equal(await page.locator('[data-field="reps"]').first().inputValue(),'8');
  await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'保存并结束训练',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('button',{name:'继承上次表现',exact:true}).click();await page.locator('legend').first().waitFor();assert.equal(await page.locator('[data-field="weight"]').first().inputValue(),'200');assert.equal(await page.locator('[data-field="reps"]').first().inputValue(),'10');assert.equal(await page.getByRole('button',{name:'未知',exact:true}).first().getAttribute('aria-pressed'),'true');
  console.log('PASS: start choice, cancel without creation, plan priority, history priority, unchanged actual RIR');


  // Contextual insertion, search, replacement and plan sync preserve actual history.
  const beforeStructure=await snapshot();const sourceWorkout=beforeStructure.workouts.find(w=>w.status==='active');const sourceVersion=structuredClone(beforeStructure.plan_versions.find(v=>v.id===sourceWorkout.plan_version_id));
  await page.locator('#view article').first().getByRole('button',{name:'在此后添加动作',exact:true}).click();assert.equal(await page.locator('#picker-position').inputValue(),'1');await page.locator('#picker-query').fill('face pull');await page.locator('#picker-equipment').selectOption('cable');await page.locator('#picker-position').selectOption('0');await page.screenshot({path:'test-results/exercise-picker.png'});await page.locator('#picker-results button').first().click();
  let current=(await snapshot()).workouts.find(w=>w.id===sourceWorkout.id);assert.equal(current.exercises[0].snapshot.name,'Face Pull');assert.equal(await page.getByRole('complementary',{name:'训练计划更新'}).count(),0,'structure edits must not pop a floating plan notice');
  await page.locator('#view article').first().getByRole('button',{name:'下移',exact:true}).click();
  await page.locator('#view article').filter({has:page.getByRole('heading',{name:/面拉/})}).getByRole('button',{name:'替换动作',exact:true}).click();await page.locator('#picker-query').fill('绳索卷腹');await page.locator('#picker-results button').first().click();
  assert.equal(await page.getByRole('button',{name:'按本次编排更新计划',exact:true}).isVisible(),true);
  await page.locator('#view article').filter({has:page.getByRole('heading',{name:/绳索卷腹/})}).getByRole('button',{name:'添加组',exact:true}).click();assert.equal(await page.locator('.plan-update').count(),0);
  await page.locator('[data-field="weight"]').first().fill('210');await page.locator('[data-field="reps"]').first().fill('10');await page.getByRole('button',{name:'确认完成',exact:true}).first().click();await page.getByText('✓ 已完成',{exact:false}).first().waitFor();
  await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('dialog').getByText(/本次动作编排与计划不同/).waitFor();await page.getByRole('dialog').getByRole('button',{name:'继续训练',exact:true}).click();assert.equal((await snapshot()).workouts.find(w=>w.id===sourceWorkout.id).status,'active');
  await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('button',{name:'保存训练并更新计划',exact:true}).click();await page.getByRole('button',{name:'返回训练',exact:true}).click();assert.equal((await snapshot()).plan_versions.length,beforeStructure.plan_versions.length);
  await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('button',{name:'保存训练并更新计划',exact:true}).click();await page.getByRole('button',{name:'保存计划新版本',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
  const synced=await snapshot();const savedWorkout=synced.workouts.find(w=>w.id===sourceWorkout.id),newVersion=synced.plan_versions.find(v=>v.id===savedWorkout.plan_sync_version_id);assert.equal(savedWorkout.status,'finished');assert.equal(savedWorkout.plan_version_id,sourceVersion.id);assert.deepEqual(synced.plan_versions.find(v=>v.id===sourceVersion.id),sourceVersion);assert.equal(newVersion.exercises.length,2);assert.equal(newVersion.exercises[0].target_weight,90);assert.equal(newVersion.exercises[1].target_sets,2);assert.equal(newVersion.exercises[1].target_weight,undefined);
  await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('button',{name:'使用计划目标',exact:true}).click();await page.locator('legend').first().waitFor();const discarded=(await snapshot()).workouts.find(w=>w.status==='active');assert.equal(discarded.plan_version_id,newVersion.id);
  await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'放弃本次录入',exact:true}).click();await page.getByRole('heading',{name:'开始训练',exact:true}).waitFor();assert.equal((await snapshot()).workouts.some(w=>w.id===discarded.id),false);assert.equal((await snapshot()).workouts.length,synced.workouts.length);
  await page.getByRole('button',{name:'空白训练',exact:true}).click();await page.getByRole('button',{name:'添加动作',exact:true}).click();await page.locator('#picker-cancel').click();assert.equal((await snapshot()).workouts.find(w=>w.status==='active').exercises.length,0);
  await context.setOffline(true);await page.getByRole('button',{name:'添加动作',exact:true}).click();await page.locator('#picker-query').fill('plank');await page.locator('#picker-equipment').selectOption('bodyweight');await page.locator('#picker-muscle').selectOption('core');await page.locator('#picker-results button').first().click();await page.locator('legend').first().waitFor();await context.setOffline(false);await page.getByRole('button',{name:'放弃本次录入',exact:true}).click();await page.getByRole('heading',{name:'开始训练',exact:true}).waitFor();
  await page.getByRole('link',{name:'数据',exact:true}).click();await page.locator('#exercise-library > summary').click();await page.locator('#exercise-search').fill('绳索卷腹');await page.locator('#exercise-equipment').selectOption('barbell');assert.equal(await page.locator('#exercise-list > p:visible').count(),0);await page.locator('#exercise-equipment').selectOption('cable');await page.locator('#exercise-muscle').selectOption('abdominals');assert.ok(await page.locator('#exercise-list > p:visible').count()>0);
  const analysisEvent=page.waitForEvent('download');await page.getByRole('button',{name:'导出分析数据',exact:true}).click();const analysisDownload=await analysisEvent;const analysisPackage=JSON.parse(await readFile(await analysisDownload.path(),'utf8'));assert.ok(analysisPackage.data.plan_versions.some(v=>v.id===newVersion.id));assert.equal(analysisPackage.data.workouts.find(w=>w.id===sourceWorkout.id).plan_version_id,sourceVersion.id);
  assert.ok(analysisPackage.analysis_metadata.workouts.some(w=>w.workout_id===sourceWorkout.id));
  const compactEvent=page.waitForEvent('download');await page.getByRole('button',{name:'导出精简分析数据',exact:true}).click();
  const compactDownload=await compactEvent,compactPackage=JSON.parse(await readFile(await compactDownload.path(),'utf8'));
  assert.equal(compactPackage.analysis_metadata.compact,true);
  for(const w of compactPackage.data.workouts)for(const e of w.exercises)for(const s of e.sets){assert.equal(s.last?.source?.raw,undefined);assert.equal(s.last?.last,undefined);}
  // Valid prefilled drafts are flagged but never auto-completed.
  await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('button',{name:'使用计划目标',exact:true}).click();
  await page.locator('legend').first().waitFor();
  await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByText(/疑似漏确认组/).waitFor();
  await page.getByRole('dialog').getByRole('button',{name:'继续训练',exact:true}).click();
  assert.ok((await snapshot()).workouts.find(w=>w.status==='active').exercises.flatMap(e=>e.sets).every(s=>!s.completed));
  await page.getByRole('button',{name:'放弃本次录入',exact:true}).click();await page.getByRole('heading',{name:'开始训练',exact:true}).waitFor();
  console.log('PASS: contextual insert, position choice, search/filters, replacement, per-workout edits, immutable plan sync, finish/cancel/discard, offline picker, compact analysis and pending-set review');
  // Direct plan editing does not create a workout and only revises one target.
  await page.getByRole('link',{name:'计划',exact:true}).click();
  const card=page.locator('article').filter({has:page.getByRole('heading',{name:'Day A',exact:true})});
  await card.locator('summary').click();
  const edit=card.locator('[data-action="edit-plan-target"]').first();
  const beforeEdit=await snapshot();
  await edit.click();
  await page.locator('#plan-target-editor [name="rest_seconds"]').fill('180');
  await page.locator('#plan-target-editor').getByRole('button',{name:'取消',exact:true}).click();
  assert.deepEqual(await snapshot(),beforeEdit);
  await edit.click();
  await page.locator('#plan-target-editor [name="rest_seconds"]').fill('180');
  await page.locator('#plan-target-editor').getByRole('button',{name:'保存计划新版本',exact:true}).click();
  await page.locator('#plan-target-editor').waitFor({state:'detached'});
  const afterEdit=await snapshot();
  const edited=afterEdit.plan_versions.find(v=>!beforeEdit.plan_versions.some(old=>old.id===v.id));
  assert.equal(afterEdit.plan_versions.length,beforeEdit.plan_versions.length+1);
  assert.equal(edited.exercises[0].rest_seconds,180);
  assert.deepEqual(edited.exercises.slice(1),newVersion.exercises.slice(1));
  assert.deepEqual(afterEdit.workouts,beforeEdit.workouts);
  assert.deepEqual(afterEdit.plan_versions.find(v=>v.id===newVersion.id),newVersion);
  assert.equal(await card.locator('details').evaluate(el=>el.open),true);
  console.log('PASS: visual plan preview, cancel, immutable per-exercise edit without creating a workout');
  // Plan CRUD uses the existing picker, with one explicit version per operation.
  await card.getByRole('button',{name:'添加动作',exact:true}).click();
  await page.locator('#picker-query').fill('Suitcase Carry (Kettlebell)');
  await page.locator('#picker-position').selectOption('0');
  await page.locator('#picker-results button').first().click();
  await page.locator('#plan-target-editor').getByRole('button',{name:'取消',exact:true}).click();
  assert.deepEqual(await snapshot(),afterEdit);
  await card.getByRole('button',{name:'添加动作',exact:true}).click();
  await page.locator('#picker-query').fill('Suitcase Carry (Kettlebell)');
  await page.locator('#picker-position').selectOption('0');
  await page.locator('#picker-results button').first().click();
  await page.locator('#plan-target-editor [name="target_sets"]').fill('2');
  await page.locator('#plan-target-editor [name="target_duration"]').fill('30');
  await page.locator('#plan-target-editor').getByRole('button',{name:'保存计划新版本',exact:true}).click();
  await page.locator('#plan-target-editor').waitFor({state:'detached'});
  const addedPlanState=await snapshot(),addedVersion=addedPlanState.plan_versions.find(v=>!afterEdit.plan_versions.some(old=>old.id===v.id));
  assert.equal(addedVersion.exercises.length,edited.exercises.length+1);
  assert.equal(addedVersion.exercises[0].target_duration,30);
  assert.equal(addedVersion.exercises[0].target_sets,2);
  await card.locator('[data-action="move-plan-target-down"]').first().click();
  await page.waitForFunction(id=>document.querySelector('.plan-exercises[open] [data-action="move-plan-target-down"]')?.dataset.id!==id,addedVersion.id);
  const movedPlanState=await snapshot(),movedVersion=movedPlanState.plan_versions.find(v=>!addedPlanState.plan_versions.some(old=>old.id===v.id));
  assert.equal(movedVersion.exercises[1].exercise_id,addedVersion.exercises[0].exercise_id);
  await card.locator('[data-action="delete-plan-target"]').nth(1).click();
  await page.waitForFunction(id=>document.querySelector('.plan-exercises[open] [data-action="delete-plan-target"]')?.dataset.id!==id,movedVersion.id);
  const deletedPlanState=await snapshot(),deletedVersion=deletedPlanState.plan_versions.find(v=>!movedPlanState.plan_versions.some(old=>old.id===v.id));
  assert.deepEqual(deletedVersion.exercises,edited.exercises);
  assert.deepEqual(deletedPlanState.workouts,afterEdit.workouts);
  assert.deepEqual(deletedPlanState.plan_versions.find(v=>v.id===edited.id),edited);
  console.log('PASS: visual plan insertion, reorder, deletion and unchanged workout history');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('PASS: recording, refresh recovery, history, mobile width, plan import/idempotency, transaction rollback, editor lock, offline plan start, backup/restore equality, malformed JSON preservation');
  await context.close();
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
