export const stores = ['profile', 'exercises', 'plans', 'plan_versions', 'workouts', 'settings'];
export function openDatabase(name = 'lifelog') {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      for (const store of stores) {
        if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, {
          keyPath: 'id'
        });
      }
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('请关闭其他 LifeLog 标签页后重试'));
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}
export function readAll(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readonly');
    const data = {};
    for (const store of stores) {
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => {
        data[store] = request.result;
      };
    }
    tx.oncomplete = () => resolve(data);
    tx.onabort = () => reject(tx.error || new Error('读取失败'));
  });
}
export function writeAll(db, data, replace = false) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('写入失败，操作已回滚'));
    try {
      for (const store of stores) {
        const target = tx.objectStore(store);
        if (replace) target.clear();
        for (const record of data[store] || []) target.put(record);
      }
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

// One transaction commits only records that changed. Collection order is not data.
export function commitChanges(db, previous, next) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('保存失败，操作已回滚'));
    try {
      for (const name of stores) {
        const before = new Map((previous?.[name] || []).map(record => [record.id, record]));
        const after = new Map((next[name] || []).map(record => [record.id, record]));
        const store = tx.objectStore(name);
        for (const key of before.keys()) if (!after.has(key)) store.delete(key);
        for (const [key, record] of after) {
          if (!before.has(key) || JSON.stringify(before.get(key)) !== JSON.stringify(record)) store.put(record);
        }
      }
    } catch (error) { tx.abort(); reject(error); }
  });
}
