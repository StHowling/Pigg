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
  await page.getByRole('heading', {
    name: '训练历史'
  }).waitFor();
  // Correct a completed historical record, preserving completion and a stable refresh URL.
  await page.getByRole('button', {
    name: '查看/修正',
    exact: true
  }).click();
  await page.locator('[data-field="reps"]').fill('11');
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  await page.reload();
  await page.getByText('✓ 已完成', {
    exact: false
  }).waitFor();
  assert.equal(await page.locator('[data-field="reps"]').inputValue(), '11');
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
  await page.locator('[data-field="weight"]').first().fill('200');await page.locator('[data-field="reps"]').first().fill('10');await page.getByRole('button',{name:'确认完成',exact:true}).first().click();await page.getByText('✓ 已完成',{exact:false}).first().waitFor();await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();
  await page.getByRole('link',{name:'计划',exact:true}).click();await page.locator('article').filter({has:page.getByRole('heading',{name:'Day A',exact:true})}).getByRole('button',{name:'编辑',exact:true}).click();
  const revised=JSON.parse(await page.locator('#plan-json').inputValue());Object.assign(revised.exercises[0],{target_weight:90,weight_unit:'lb',target_reps:8});await page.locator('#plan-json').fill(JSON.stringify(revised));await page.getByRole('button',{name:'校验并保存计划',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#plan-json').value==='');
  await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();assert.equal((await snapshot()).workouts.filter(w=>w.status==='active').length,0);
  await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('button',{name:'使用计划目标',exact:true}).click();await page.locator('legend').first().waitFor();assert.equal(await page.locator('[data-field="weight"]').first().inputValue(),'90');assert.equal(await page.locator('[data-field="reps"]').first().inputValue(),'8');
  await page.getByRole('button',{name:'结束训练',exact:true}).click();await page.getByRole('heading',{name:'训练历史',exact:true}).waitFor();await page.getByRole('link',{name:'首页',exact:true}).click();await page.getByRole('button',{name:'Day A',exact:true}).click();await page.getByRole('button',{name:'继承上次表现',exact:true}).click();await page.locator('legend').first().waitFor();assert.equal(await page.locator('[data-field="weight"]').first().inputValue(),'200');assert.equal(await page.locator('[data-field="reps"]').first().inputValue(),'10');assert.equal(await page.getByRole('button',{name:'未知',exact:true}).first().getAttribute('aria-pressed'),'true');
  console.log('PASS: start choice, cancel without creation, plan priority, history priority, unchanged actual RIR');

  if (errors.length) throw new Error(errors.join('\n'));
  console.log('PASS: recording, refresh recovery, history, mobile width, plan import/idempotency, transaction rollback, editor lock, offline plan start, backup/restore equality, malformed JSON preservation');
  await context.close();
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
