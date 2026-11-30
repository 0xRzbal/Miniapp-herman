import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import './App.css';
import './sakuga.css';
import './theme-neon.css';

function showLanding() {
  document.getElementById('splash')?.remove();
  document.getElementById('root')!.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#05080a;background-image:radial-gradient(rgba(43,255,163,.05) 1px,transparent 1px);background-size:6px 6px;font-family:Inter,-apple-system,sans-serif;color:#d9f6ec;padding:24px">
      <div style="background:#0c1216;border:2px solid #2f5d4e;border-radius:16px;padding:34px 30px;max-width:420px;width:100%;text-align:center;box-shadow:6px 7px 0 #0a3d2c">
        <div style="width:58px;height:58px;border-radius:14px;background:#2bffa3;border:2px solid #d9f6ec;display:grid;place-items:center;margin:0 auto 20px;font-size:24px;box-shadow:2px 3px 0 #0a3d2c">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#04120c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 10l-4 4l6 6l4-16l-18 7l4 2l2 6l3-4"/></svg>
        </div>
        <div style="display:inline-block;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#04120c;background:#2bffa3;border:1.5px solid #d9f6ec;border-radius:8px;padding:5px 12px;margin-bottom:16px;box-shadow:2px 2px 0 #0a3d2c">Telegram Mini App</div>
        <h1 style="font-family:'JetBrains Mono',ui-monospace,monospace;font-weight:700;letter-spacing:.01em;font-size:27px;line-height:1.1;margin-bottom:8px;color:#d9f6ec">rzbal Hub</h1>
        <p style="color:#93b8ab;font-size:13.5px;line-height:1.65">Hub ini cuma bisa dibuka dari Telegram.</p>
        <a href="https://t.me/rzbalHermes_bot" style="display:inline-block;margin-top:22px;padding:11px 22px;border-radius:12px;background:#2bffa3;border:2px solid #d9f6ec;color:#04120c;font-weight:800;font-size:13.5px;text-decoration:none;box-shadow:3px 4px 0 #0a3d2c">Buka di Telegram</a>
        <div style="margin-top:22px;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#64857a">by rzbal</div>
      </div>
    </div>`;
}

function mountApp() {
  createRoot(document.getElementById('root')!).render(<App />);
  requestAnimationFrame(() => {
    const splash = document.getElementById('splash');
    if (splash) {
      splash.classList.add('hide');
      setTimeout(() => splash.remove(), 300);
    }
  });
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

// Wait for window.load so async scripts (Telegram SDK) have executed
function boot() {
  // Telegram SDK creates window.Telegram.WebApp in ALL environments.
  // Only trust it when initData is non-empty (= real Telegram MiniApp session).
  const tg = (window as any).Telegram?.WebApp;
  const isTg = !!(tg && tg.initData);
  if (isTg) {
    mountApp();
    return;
  }
  fetch('/api/settings')
    .then(r => r.json())
    .then(s => {
      const mo = s.miniapp_only;
      const hubLocked = typeof mo === 'object' ? !!mo.hub : !!mo;
      if (hubLocked) showLanding();
      else mountApp();
    })
    .catch(() => mountApp());
}

if (document.readyState === 'complete') {
  boot();
} else {
  window.addEventListener('load', boot);
}
