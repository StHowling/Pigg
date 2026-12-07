export const collections = ['profile', 'exercises', 'plans', 'plan_versions', 'workouts', 'settings'];
export function validatePackage(value) {
  const errors = [];
  const fail = (path, message) => errors.push(`${path}: ${message}`);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['$: 必须是对象'];
  if (value.schema_version !== '1.0') fail('schema_version', '仅支持 1.0');
  if (!['plan', 'analysis', 'backup'].includes(value.type)) fail('type', '必须为 plan、analysis 或 backup');
  if (!value.data || typeof value.data !== 'object') return [...errors, 'data: 必须是对象'];
  for (const name of collections) {
    const records = value.data[name];
    if (!Array.isArray(records)) {
      fail(`data.${name}`, '必须是数组');
      continue;
    }
    const ids = new Set();
    records.forEach((record, index) => {
      const path = `data.${name}[${index}]`;
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        fail(path, '必须是对象');
        return;
      }
      if (typeof record.id !== 'string' || !record.id.trim()) fail(`${path}.id`, '必须是非空字符串');
      if (ids.has(record.id)) fail(`${path}.id`, '包内 ID 重复');
      ids.add(record.id);
    });
  }
  return errors;
}
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
export function mergeData(current, incoming) {
  const result = {};
  for (const name of collections) {
    const records = new Map(current[name].map(record => [record.id, record]));
    for (const record of incoming[name]) {
      if (name === 'exercises' && records.has(record.id) && Object.entries(record).every(([key,value]) => canonical(records.get(record.id)[key]) === canonical(value))) continue;
      if (records.has(record.id) && canonical(records.get(record.id)) !== canonical(record)) throw new Error(`${name}.${record.id}: 内容冲突，未写入`);
      records.set(record.id, record);
    }
    result[name] = [...records.values()];
  }
  return result;
}
