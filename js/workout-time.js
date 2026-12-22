export function paused(w) {
  return w?.status === 'active' && w.pause_intervals?.at(-1)?.ended_at === null;
}

export function validPauses(w) {
  if (w.pause_intervals === undefined) return true;
  if (!Array.isArray(w.pause_intervals)) return false;
  const date = value => typeof value === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
  let previous = date(w.started_at);
  const limit = w.status === 'finished' ? date(w.ended_at) : Infinity;
  return w.pause_intervals.every((p,i) => {
    const start = date(p?.started_at);
    if (!(start >= previous && start <= limit)) return false;
    if (p.ended_at === null) return i === w.pause_intervals.length-1 && paused(w);
    previous = date(p.ended_at);
    return previous >= start && previous <= limit;
  });
}

export function changePause(w, settings, pause, now = new Date().toISOString()) {
  if (w.status !== 'active' || paused(w) === pause) return;
  const intervals = [...(w.pause_intervals || [])];
  if (pause) intervals.push({started_at:now, ended_at:null});
  else intervals[intervals.length-1] = {...intervals.at(-1), ended_at:now};
  if (!validPauses({...w,pause_intervals:intervals})) throw Error('暂停时间顺序异常，请检查设备时间');
  w.pause_intervals = intervals;
  settings.rest_timer = null;
}

export function workoutTime(w, now = Date.now()) {
  const end = w.status === 'active' ? now : Date.parse(w.ended_at);
  const elapsed = end - Date.parse(w.started_at);
  if (!Number.isFinite(elapsed) || elapsed < 0 || !validPauses(w)) return null;
  const gaps = (w.pause_intervals || []).reduce((sum,p) =>
    sum + Math.max(0,(p.ended_at === null ? end : Date.parse(p.ended_at)) - Date.parse(p.started_at)),0);
  return {elapsed_seconds:elapsed/1000, paused_seconds:gaps/1000, training_seconds:(elapsed-gaps)/1000};
}
