export const APP_VERSION = '0.1.14';
export async function setupUpdates({beforeReload, onError}) {
  let panel = document.querySelector('#updates');
  if (!panel) {
    panel=document.createElement('aside');panel.id='updates';panel.setAttribute('aria-label','应用更新');
    const header=document.querySelector('header');if(header)header.after(panel);else document.body.prepend(panel);
  }
  panel.innerHTML = `<span>v${APP_VERSION}</span> <button id="check-update">检查更新</button> <span id="update-status" role="status"></span>`;
  if (!('serviceWorker' in navigator)) return;
  const message = document.querySelector('#update-status');
  const button = document.querySelector('#check-update');
  let ready = false, applying = false, checking = false;
  let hadController = !!navigator.serviceWorker.controller;
  const announce = () => { ready = true; message.textContent = '新版本已就绪'; button.textContent = '使用新版本'; button.classList.add('primary'); };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) announce();
    hadController = true;
  });
  const registration = await navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'});
  const watch = worker => {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && hadController) message.textContent = '更新已下载，正在启用…';
      if (worker.state === 'redundant') message.textContent = '更新下载失败，请重试';
    });
  };
  watch(registration.installing);
  registration.addEventListener('updatefound', () => {
    if (hadController) message.textContent = '正在下载新版本…';
    watch(registration.installing);
  });
  if (registration.waiting) announce();
  button.onclick = async () => {
    if (checking || applying) return;
    try {
      if (ready) {
        applying = true;
        button.disabled = true;
        await beforeReload();
        // Form drafts are local to this tab; training inputs have already been committed.
        const drafts = {};
        for (const field of document.querySelectorAll('textarea,input:not([type=file])')) {
          if (field.id) drafts[field.id] = field.value;
        }
        sessionStorage.setItem('lifelog-update-drafts',JSON.stringify({hash:location.hash,values:drafts}));
        if (registration.waiting) {
          const activated = new Promise((resolve,reject) => {
            const timer=setTimeout(()=>reject(new Error('更新尚未激活，请稍后重试')),10000);
            navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve();},{once:true});
          });
          registration.waiting.postMessage({type:'SKIP_WAITING'});
          await activated;
        }
        location.reload();
      } else {
        checking = true;
        if (!navigator.onLine) throw new Error('当前离线，联网后再检查更新');
        message.textContent = '正在检查更新…';
        await registration.update();
        if (!registration.installing && !ready) message.textContent = '当前已是最新版本';
      }
    } catch(error) { onError(error); }
    finally { checking=false; applying=false; button.disabled=false; }
  };
  let lastCheck = Date.now();
  const check = () => {
    if (document.visibilityState==='visible' && navigator.onLine && Date.now()-lastCheck>60000) {
      lastCheck=Date.now(); registration.update().catch(onError);
    }
  };
  document.addEventListener('visibilitychange',check);
  window.addEventListener('online',()=>{lastCheck=0;check();});
  try {
    const saved=JSON.parse(sessionStorage.getItem('lifelog-update-drafts')||'null');
    if (saved && saved.hash===location.hash) for(const [id,value] of Object.entries(saved.values)) {
      const field=document.getElementById(id);if(field){field.value=value;if(id==='json'||id==='plan-json')field.dispatchEvent(new Event('input',{bubbles:true}));}
    }
    sessionStorage.removeItem('lifelog-update-drafts');
  } catch { sessionStorage.removeItem('lifelog-update-drafts'); }
}
