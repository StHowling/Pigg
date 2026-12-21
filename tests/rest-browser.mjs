import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const {
  webkit
} = createRequire(import.meta.url)('playwright');
const root = resolve('.');
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + '/') && !file.startsWith(root + '\\')) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Content-Type', {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.svg': 'image/svg+xml'
    }[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await webkit.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined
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
  page.on('dialog', dialog => dialog.accept());
  await page.clock.install({
    time: new Date('2026-12-07T12:00:00Z')
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole('button', {
    name: '空白训练',
    exact: true
  }).click();
  await page.locator('#rest-start').waitFor();
  assert.equal(await page.locator('#rest-auto-start').isChecked(), true);
  const snapshot = () => page.evaluate(async () => {
    const {
      openDatabase,
      readAll
    } = await import('./js/db.js');
    const db = await openDatabase();
    const result = await readAll(db);
    db.close();
    return result;
  });
  const timer = async () => (await snapshot()).settings[0].rest_timer;
  const waitState = state => page.waitForFunction(expected => {
    const panel = document.querySelector('#rest-panel');
    if (!panel || panel.hidden || document.querySelector('#status').textContent !== '已保存') return false;
    return expected === 'idle' ? !panel.classList.contains('is-timing') : panel.classList.contains('is-timing') && document.querySelector('#rest-toggle')?.textContent === expected;
  }, state);
  await page.locator('#rest-duration').fill('60');
  await page.locator('#rest-start').click();
  await waitState('暂停');
  assert.equal((await timer()).duration_seconds, 60);
  await page.locator('#rest-toggle').click();
  await waitState('继续');
  const paused = (await timer()).remaining_ms;
  await page.clock.fastForward(180000);
  assert.equal((await timer()).remaining_ms, paused);
  await page.reload();
  await waitState('继续');
  assert.equal((await timer()).remaining_ms, paused);
  await page.locator('#rest-plus').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  assert.ok((await timer()).remaining_ms > paused + 29000);
  await page.locator('#rest-minus').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  assert.equal((await timer()).remaining_ms, paused);
  await page.locator('#rest-toggle').click();
  await waitState('暂停');
  await page.clock.fastForward(20000);
  const remaining = await page.locator('#rest-countdown').innerText();
  assert.ok(/^00:(3\d|40)$/.test(remaining));
  await page.getByRole('link', {
    name: '数据',
    exact: true
  }).click();
  assert.equal(await page.locator('#rest-controls').isVisible(), true);
  await page.getByRole('link', {
    name: '首页',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: /恢复/
  }).click();
  await page.locator('#rest-cancel').click();
  await waitState('idle');
  await page.locator('#rest-auto-start').uncheck();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  await page.getByText('自动休息已关闭，完成组后不会自动计时。', {exact: true}).waitFor();
  await page.getByRole('button', {
    name: '添加动作',
    exact: true
  }).click();
  await page.locator('#picker-query').fill('Squat');
  await page.locator('#picker-results button[data-exercise-id="squat"]').click();
  await page.locator('[data-field="weight"]').fill('90');
  await page.locator('[data-field="reps"]').fill('10');
  await page.getByRole('button', {
    name: '确认完成',
    exact: true
  }).click();
  await page.getByText('✓ 已完成', {
    exact: false
  }).waitFor();
  assert.equal(await timer(), null);
  await page.getByRole('button', {
    name: '取消完成',
    exact: true
  }).click();
  await page.getByText('1 · 未完成', {
    exact: true
  }).waitFor();
  await page.locator('#rest-auto-start').check();
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  await page.locator('fieldset details > summary').click();
  await page.locator('[data-field="set_type"]').selectOption('warmup');
  await page.getByRole('button', {
    name: '确认完成',
    exact: true
  }).click();
  await waitState('暂停');
  const warmupTimer = await timer();
  await page.locator('[data-action="insert-ex"]').click();
  await page.locator('#picker-query').fill('face pull');
  await page.locator('#picker-results button').first().click();
  const cards = page.locator('#view > article');
  await cards.nth(1).waitFor();
  const original = await cards.first().elementHandle();
  for (const [action, index] of [['move-ex-down', 1], ['move-ex', 0]]) {
    await original.$eval('[data-action="' + action + '"]', b => b.click());
    await waitState('暂停');
    assert.equal(await original.evaluate(el => el.isConnected), true);
    assert.equal(await cards.nth(index).locator('fieldset').first().getAttribute('data-e'), String(index));
    assert.equal((await timer()).id, warmupTimer.id);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    assert.ok(await page.locator('#rest-panel').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return getComputedStyle(el).position === 'fixed' && rect.bottom <= innerHeight && rect.bottom >= innerHeight - 12;
    }));
  }
  await cards.nth(1).locator('[data-action="delete-ex"]').evaluate(b => b.click());
  await cards.nth(1).waitFor({state:'detached'});
  assert.equal(warmupTimer.duration_seconds, 90);
  assert.equal(warmupTimer.set_id, (await snapshot()).workouts.find(w => w.status === 'active').exercises[0].sets[0].id);
  await page.getByRole('button', {
    name: '取消完成',
    exact: true
  }).click();
  await page.getByText('热身 · 未完成', {
    exact: true
  }).waitFor();
  await waitState('idle');
  assert.equal(await timer(), null);
  await page.locator('fieldset details > summary').click();
  await page.locator('[data-field="set_type"]').selectOption('working');
  await page.getByRole('button', {
    name: '确认完成',
    exact: true
  }).click();
  await waitState('暂停');
  assert.equal((await timer()).duration_seconds, 90);
  const firstTimer = await timer();
  await page.getByRole('button', {
    name: '添加组',
    exact: true
  }).click();
  await page.locator('[data-field="weight"]').nth(1).fill('90');
  await page.locator('[data-field="reps"]').nth(1).fill('10');
  await page.getByRole('button', {
    name: '确认完成',
    exact: true
  }).click();
  await page.waitForFunction(() => document.querySelectorAll('.set-row.is-done').length === 2);
  const secondTimer = await timer();
  assert.notEqual(secondTimer.id, firstTimer.id);
  const secondSet = async () => (await snapshot()).workouts.find(w => w.status === 'active').exercises[0].sets[1];
  await page.locator('[data-field="reps"]').nth(1).fill('');
  await page.waitForTimeout(100);
  assert.equal((await secondSet()).completed, true);
  assert.equal((await secondSet()).reps, 10);
  assert.equal((await timer()).id, secondTimer.id);
  await page.locator('[data-field="reps"]').nth(1).fill('12');
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  assert.equal((await secondSet()).reps, 12);
  assert.equal((await secondSet()).completed, true);
  assert.equal((await timer()).id, secondTimer.id);
  // Undoing an accidental completion returns to the rest that was still counting.
  await page.getByRole('button', {name: '取消完成', exact: true}).nth(1).click();
  await page.waitForFunction(() => document.querySelectorAll('.set-row.is-done').length === 1);
  await waitState('暂停');
  assert.equal((await timer()).id, firstTimer.id);
  await page.getByRole('button', {name: '确认完成', exact: true}).click();
  await page.waitForFunction(() => document.querySelectorAll('.set-row.is-done').length === 2);
  const thirdTimer = await timer();
  assert.notEqual(thirdTimer.id, firstTimer.id);
  // Undoing a different set leaves the current rest alone.
  await page.getByRole('button', {
    name: '取消完成',
    exact: true
  }).first().click();
  await page.waitForFunction(() => document.querySelectorAll('.set-row.is-done').length === 1);
  assert.equal((await timer()).id, thirdTimer.id);
  // Its earlier rest belonged to the set just undone, so this undo ends the rest.
  await page.getByRole('button', {
    name: '取消完成',
    exact: true
  }).click();
  await waitState('idle');
  assert.equal(await timer(), null);
  // A workout pause ends rest and stays open through reload.
  await page.locator('#rest-start').click();
  await waitState('暂停');
  await page.locator('[data-action="pause-workout"]').last().click();
  await page.locator('#pause-note').fill('回家');
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  assert.equal(await timer(),null);
  await page.clock.fastForward(60000);
  await page.reload();
  assert.equal(await page.locator('#pause-note').inputValue(),'回家');
  assert.ok(await page.locator('[data-action="done"]').first().isDisabled());
  assert.ok(await page.locator('#rest-panel').isHidden());
  await page.locator('[data-action="resume-workout"]').first().click();
  await waitState('idle');
  assert.ok(await page.locator('[data-action="done"]').first().isEnabled());
  const gap = (await snapshot()).workouts.find(w => w.status === 'active').pause_intervals[0];
  assert.ok(Date.parse(gap.ended_at)-Date.parse(gap.started_at)>=60000);
  await page.locator('#rest-duration').fill('1');
  await page.locator('#rest-start').click();
  await waitState('暂停');
  await page.clock.fastForward(2000);
  await page.getByText('休息结束，可以开始下一组。', {
    exact: true
  }).waitFor();
  assert.equal(await page.locator('#rest-panel').evaluate(panel => panel.classList.contains('is-finished')), true);
  const notified = (await timer()).notified_at;
  await page.clock.fastForward(60000);
  assert.equal((await timer()).notified_at, notified);
  await page.locator('#rest-plus').click();
  await waitState('暂停');
  assert.ok((await timer()).end_at);
  await mkdir('test-results', {
    recursive: true
  });
  await page.screenshot({
    path: 'test-results/rest-timer.png'
  });
  await page.getByRole('button', {
    name: '结束训练',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '保存并结束训练',
    exact: true
  }).click();
  await page.getByRole('heading', {
    name: '训练历史',
    exact: true
  }).waitFor();
  assert.equal(await timer(), null);
  assert.equal(await page.locator('#rest-panel').isVisible(), false);
  // A plan value wins over a changed default, and a paused clock survives backup/restore.
  await page.getByRole('link', {
    name: '数据',
    exact: true
  }).click();
  await page.locator('#rest-settings > summary').click();
  await page.locator('#rest-default-seconds').fill('150');
  await page.locator('#rest-default-seconds').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='已保存');
  await page.locator('#rest-sound-setting').uncheck();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='已保存');
  await page.reload();await page.getByRole('button',{name:'完整备份',exact:true}).waitFor();
  assert.equal((await snapshot()).settings[0].rest_sound_enabled,false);assert.equal((await snapshot()).settings[0].rest_default_seconds,150);
  await page.waitForFunction(() => document.querySelector('#status').textContent === '已保存');
  const example = await readFile('examples/training_plan.json', 'utf8');
  await page.locator('#json').fill(example);
  await page.getByRole('button', {
    name: '合并导入',
    exact: true
  }).click();
  await page.waitForFunction(() => document.querySelector('#json').value === '');
  await page.getByRole('link', {
    name: '首页',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: 'Day A',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '使用计划目标',
    exact: true
  }).click();
  await page.locator('[data-field="weight"]').first().fill('100');
  await page.locator('[data-field="reps"]').first().fill('10');
  await page.getByRole('button', {
    name: '确认完成',
    exact: true
  }).first().click();
  await waitState('暂停');
  assert.equal((await timer()).duration_seconds, 120);
  await page.locator('#rest-toggle').click();
  await waitState('继续');
  const backupTimer = await timer();
  await page.getByRole('link', {
    name: '数据',
    exact: true
  }).click();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', {
    name: '完整备份',
    exact: true
  }).click();
  const download = await downloadEvent;
  await page.waitForFunction(() => !document.querySelector('#view').textContent.includes('最近发起备份：尚未备份'));
  const backup = await readFile(await download.path(), 'utf8');
  await page.locator('#json').fill(backup);
  await page.getByRole('button', {
    name: '完整替换恢复',
    exact: true
  }).click();
  await page.waitForFunction(() => document.querySelector('#json').value === '');
  assert.deepEqual(await timer(), backupTimer);
  await page.getByRole('link', {
    name: '首页',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: /恢复/
  }).click();
  await page.getByRole('button', {
    name: '放弃本次录入',
    exact: true
  }).click();
  await page.getByRole('heading', {
    name: '开始训练',
    exact: true
  }).waitFor();
  assert.equal(await timer(), null);
  // An explicit zero rest in a plan disables automatic rest for that exercise.
  await page.getByRole('link', {
    name: '计划',
    exact: true
  }).click();
  await page.locator('#plan-json').fill(JSON.stringify({
    name: 'No rest',
    exercises: [{
      exercise_id: 'squat',
      target_sets: 1,
      target_weight: 90,
      weight_unit: 'lb',
      target_reps: 8,
      rest_seconds: 0
    }]
  }));
  await page.getByRole('button', {
    name: '校验并保存计划',
    exact: true
  }).click();
  await page.getByRole('heading', {
    name: 'No rest',
    exact: true
  }).waitFor();
  await page.getByRole('link', {
    name: '首页',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: 'No rest',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '使用计划目标',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '确认完成',
    exact: true
  }).click();
  await page.getByText('✓ 已完成', {
    exact: false
  }).waitFor();
  assert.equal(await timer(), null);
  assert.deepEqual(errors, []);
  console.log('PASS: manual/auto rest, plan priority/default/zero, warm-up rest, confirmed-value edits, undo restores earlier rest, pause/resume, adjust, expiry once, source undo/reset, refresh and backup recovery, cross-page panel, finish/discard cleanup');
  await context.close();
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
