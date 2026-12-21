import {paused} from './workout-time.js';
import { createRestTimer, remainingRestMs, pauseRestTimer, resumeRestTimer, adjustRestTimer, finishExpiredRest, formatRestTime, restSeconds, validRestSeconds } from './rest-timer.js';
export function mountRestTimer({
  getData,
  persist,
  onError
}) {
  const panel = document.createElement('aside');
  panel.id = 'rest-panel';
  panel.setAttribute('aria-label', '组间休息计时器');
  panel.hidden = true;
  panel.innerHTML = '<div class="rest-heading"><strong id="rest-caption">组间休息</strong><label class="rest-check"><input id="rest-auto-start" type="checkbox">自动休息</label></div><p id="rest-label"></p><div id="rest-idle"><label for="rest-duration">手动休息（秒）</label><input id="rest-duration" type="number" min="1" max="86400" step="1" inputmode="numeric"><button id="rest-start">开始休息</button></div><div id="rest-controls" hidden><output id="rest-countdown" aria-label="剩余休息时间" aria-live="off">00:00</output><button id="rest-toggle">暂停</button><button id="rest-minus">−30秒</button><button id="rest-plus">+30秒</button><button id="rest-cancel">取消休息</button></div><p id="rest-announcement" role="status" aria-live="polite"></p>';
  document.querySelector('nav').after(panel);
  const find = selector => panel.querySelector(selector);
  const settings = () => getData().settings[0];
  const workout = () => getData().workouts.find(w => w.status === 'active' && !paused(w));
  let audio = null,
    expiryBusy = false,
    lastWorkoutId = null,
    lastDefault = null,
    wakeLock = null,
    wakePending = false,
    wakeRetryAt = 0;
  const keepAwake = () => settings()?.rest_keep_awake !== false;
  // Best effort: hold the screen on while a rest counts down, so the phone does not auto-lock
  // and suspend the page before the alert. A manual lock or app switch still suspends it.
  function syncWakeLock(want) {
    if (!navigator.wakeLock) return;
    if (!want) {
      if (wakeLock) {
        const lock = wakeLock;
        wakeLock = null;
        lock.release().catch(() => {});
      }
      return;
    }
    if (wakeLock || wakePending || document.visibilityState !== 'visible' || Date.now() < wakeRetryAt) return;
    wakePending = true;
    navigator.wakeLock.request('screen').then(lock => {
      wakeLock = lock;
      lock.addEventListener('release', () => {
        if (wakeLock === lock) wakeLock = null;
      });
      if (!wantsWake()) syncWakeLock(false);
    }).catch(() => {
      wakeRetryAt = Date.now() + 10000;
    }).finally(() => {
      wakePending = false;
    });
  }
  function wantsWake() {
    const current = settings()?.rest_timer;
    return keepAwake() && current?.status === 'running' && current.workout_id === workout()?.id;
  }
  function prepareSound() {
    // Called from taps: unlocks audio and requests the wake lock while user activation is fresh.
    if (keepAwake() && workout()) {
      wakeRetryAt = 0;
      syncWakeLock(true);
    }
    if (settings()?.rest_sound_enabled === false) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio = audio || new Audio();
      audio.resume().catch(() => {});
    } catch {}
  }
  function playSound() {
    if (settings()?.rest_sound_enabled === false || !audio || audio.state !== 'running') return;
    try {
      // Two bursts of alternating square-wave beeps: about 11 dB louder than a soft sine and
      // rich in the 1–4 kHz range, so the alert cuts through gym music. Lowpass trims harshness.
      const filter = audio.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 4000;
      filter.connect(audio.destination);
      const begin = audio.currentTime + .02;
      for (let burst = 0; burst < 2; burst++) for (let i = 0; i < 4; i++) {
        const oscillator = audio.createOscillator(),
          gain = audio.createGain(),
          start = begin + burst * 1.1 + i * .22;
        oscillator.type = 'square';
        oscillator.frequency.value = i % 2 ? 1319 : 1047;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(.32, start + .01);
        gain.gain.setValueAtTime(.32, start + .15);
        gain.gain.linearRampToValueAtTime(0, start + .17);
        oscillator.connect(gain);
        gain.connect(filter);
        oscillator.start(start);
        oscillator.stop(start + .18);
      }
    } catch {}
  }
  function notify(timerId) {
    const soundIfCurrent=()=>{if(settings().rest_timer?.id===timerId&&settings().rest_timer.status==='finished')playSound();};
    if(audio&&audio.state!=='running')audio.resume().then(soundIfCurrent).catch(()=>{});else soundIfCurrent();
    if (document.visibilityState === 'visible' && navigator.vibrate) try {
      navigator.vibrate([150, 80, 150]);
    } catch {}
  }
  function resize() {
    // Mobile keyboards can shrink/pan the visible viewport while fixed
    // elements still use the layout viewport. Re-anchor after layout changes.
    const viewport = window.visualViewport;
    const pinned = panel.classList.contains('is-timing') && !panel.hidden;
    const gap = pinned && viewport && viewport.scale === 1
      ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)) : 0;
    panel.style.bottom = gap ? gap + 'px' : '';
    const space = pinned ? Math.ceil(panel.getBoundingClientRect().height) + 12 + gap : 0;
    document.documentElement.style.setProperty('--rest-panel-space', space + 'px');
  }
  function setText(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }
  function render() {
    const active = workout(),
      current = settings()?.rest_timer,
      linked = current && active?.id === current.workout_id ? current : null;
    const workoutPage = location.hash.split('/')[0] === '#workout';
    panel.hidden = !active || !linked && !workoutPage;
    panel.classList.toggle('is-timing', !!linked);
    panel.classList.toggle('is-finished', linked?.status === 'finished');
    syncWakeLock(wantsWake());
    if (panel.hidden) {
      resize();
      return;
    }
    find('#rest-auto-start').checked = settings().rest_auto_start !== false;
    const value = restSeconds(settings());
    if ((lastWorkoutId !== active.id || lastDefault !== value) && document.activeElement !== find('#rest-duration')) find('#rest-duration').value = String(value);
    lastWorkoutId = active.id;
    lastDefault = value;
    find('#rest-idle').hidden = !!linked;
    find('#rest-controls').hidden = !linked;
    setText(find('#rest-caption'), linked?.status === 'finished' ? '休息结束' : linked?.status === 'paused' ? '休息已暂停' : '组间休息');
    setText(find('#rest-label'), linked?.label || (settings().rest_auto_start !== false ? '完成力量组（含热身）后自动开始，计划休息时长优先。' : '自动休息已关闭，完成组后不会自动计时。'));
    if (linked) {
      setText(find('#rest-countdown'), formatRestTime(remainingRestMs(linked)));
      setText(find('#rest-toggle'), linked.status === 'paused' ? '继续' : linked.status === 'finished' ? '重新计时' : '暂停');
    }
    setText(find('#rest-announcement'), linked?.status === 'finished' ? '休息结束，可以开始下一组。' : '');
    const auto = document.querySelector('#rest-auto-setting');
    if (auto) auto.checked = settings().rest_auto_start !== false;
    const sound = document.querySelector('#rest-sound-setting');
    if (sound) sound.checked = settings().rest_sound_enabled !== false;
    const awake = document.querySelector('#rest-awake-setting');
    if (awake) awake.checked = keepAwake();
    resize();
  }
  async function tick() {
    if (expiryBusy) return;
    const current = settings()?.rest_timer,
      active = workout();
    if (current && current.workout_id === active?.id) {
      const next = finishExpiredRest(current);
      if (next !== current) {
        expiryBusy = true;
        settings().rest_timer = next;
        try {
          await persist();
          if (settings().rest_timer?.id === next.id && settings().rest_timer.status === 'finished') notify(next.id);
        } catch (error) {
          onError(error);
        } finally {
          expiryBusy = false;
        }
      }
    }
    render();
  }
  function run(action) {
    return async () => {
      try {
        prepareSound();
        await action();
        await persist();
        await tick();
        render();
      } catch (error) {
        onError(error);
      }
    };
  }
  find('#rest-start').onclick = run(() => {
    const seconds = Number(find('#rest-duration').value);
    if (!validRestSeconds(seconds)) throw new Error('休息时长须大于 0 且不超过 86400 秒');
    const active = workout();
    if (!active) throw new Error('请先开始训练');
    settings().rest_timer = createRestTimer({
      workoutId: active.id,
      seconds
    });
  });
  find('#rest-toggle').onclick = run(() => {
    const current = settings().rest_timer;
    if (!current) return;
    settings().rest_timer = current.status === 'paused' ? resumeRestTimer(current) : current.status === 'finished' ? createRestTimer({
      workoutId: current.workout_id,
      setId: current.set_id,
      label: current.label,
      seconds: current.duration_seconds
    }) : pauseRestTimer(current);
  });
  find('#rest-minus').onclick = run(() => {
    settings().rest_timer = adjustRestTimer(settings().rest_timer, -30);
  });
  find('#rest-plus').onclick = run(() => {
    settings().rest_timer = adjustRestTimer(settings().rest_timer, 30);
  });
  find('#rest-cancel').onclick = run(() => {
    settings().rest_timer = null;
  });
  find('#rest-auto-start').onchange = run(() => {
    settings().rest_auto_start = find('#rest-auto-start').checked;
  });
  const interval = setInterval(() => tick().catch(onError), 500);
  document.addEventListener('visibilitychange', () => tick().catch(onError));
  window.addEventListener('pageshow', () => tick().catch(onError));
  window.visualViewport?.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('scroll', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(panel);
  render();
  tick().catch(onError);
  return {
    render,
    prepareSound,
    testSound: async () => {
      prepareSound();
      try {
        if (audio && audio.state !== 'running') await audio.resume();
        playSound();
      } catch {}
    },
    dispose: () => {
      clearInterval(interval);
      window.visualViewport?.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('scroll', resize);
      syncWakeLock(false);
      panel.remove();
      document.documentElement.style.setProperty('--rest-panel-space', '0px');
    }
  };
}
