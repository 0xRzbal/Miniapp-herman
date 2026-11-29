import { useState } from 'react';
import EmbedBox from '../components/EmbedBox';
import type { EmbedService } from '../config';

function openExternal(url: string) {
  const tg = (window as any)?.Telegram?.WebApp;
  try {
    if (tg?.openLink) { tg.openLink(url); return; }
  } catch {}
  window.open(url, '_blank', 'noopener');
}

export default function EmbedPage({ service, onBack }: { service: EmbedService; onBack: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const target = `${service.url}${service.entryPath}`;
  return (
    <div className="embed-page">
      <div className="embed-bar">
        <button className="embed-back" onClick={onBack} aria-label="Kembali ke beranda">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          Home
        </button>
        <button className="embed-ext" onClick={() => openExternal(target)} aria-label={`Buka ${service.name} di browser`}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <path d="M15 3h6v6M10 14L21 3" />
          </svg>
        </button>
      </div>
      <EmbedBox label={`Memuat ${service.name}`} loaded={loaded}>
        <iframe src={target} title={service.name} onLoad={() => setLoaded(true)} />
      </EmbedBox>
    </div>
  );
}
