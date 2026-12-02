function telegramInitData() {
  const sdkData = window.Telegram?.WebApp?.initData;
  const url = new URL(window.location.href);
  const launchData = sdkData || new URLSearchParams(url.hash.slice(1)).get('tgWebAppData') ||
    url.searchParams.get('tgWebAppData');
  try {
    if (launchData) window.sessionStorage.setItem('fbot-launch', launchData);
    return launchData || window.sessionStorage.getItem('fbot-launch');
  } catch {
    return launchData;
  }
}

function telegramLaunchUser() {
  try { return JSON.parse(new URLSearchParams(telegramInitData()).get('user')); }
  catch { return null; }
}

(function installTelegramAuthentication(){
  'use strict';
  const originalFetch=window.fetch.bind(window);
  window.fetch=function telegramFetch(input,options={}){
    const raw=input instanceof Request?input.url:String(input);
    const url=new URL(raw,window.location.href);
    if(url.origin!==window.location.origin||!url.pathname.startsWith('/api/'))return originalFetch(input,options);
    const initData=telegramInitData();
    if(!initData)return originalFetch(input,options);
    const headers=new Headers(input instanceof Request?input.headers:undefined);
    new Headers(options.headers).forEach((value,key)=>headers.set(key,value));
    headers.set('Authorization','tma '+initData);
    if (/^\/api\/admin\/(?:logs|tech)(?:\/|$)/.test(url.pathname) || url.pathname === '/api/admin/session') {
      let token;
      try { token = window.sessionStorage.getItem('fbot-tech-session'); } catch {}
      if (token) headers.set('X-Tech-Session', token);
    }
    return originalFetch(input,{...options,headers});
  };
})();
