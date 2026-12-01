import { useEffect, useState } from 'react';
import EmbedBox from '../components/EmbedBox';
import type { EmbedService } from '../config';
import { initDataHeader } from '../lib/telegram';

export default function EmbedPage({ service }: { service: EmbedService }) {
  const [loaded, setLoaded] = useState(false);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setSrc(null);
    fetch(`/api/auth-token?service=${service.id}`, { headers: initDataHeader() })
      .then(r => r.json())
      .then(({ token }) => {
        if (cancelled) return;
        if (token) {
          const redirect = encodeURIComponent(service.entryPath);
          setSrc(`/internal/embed-auth?t=${token}&service=${service.id}&redirect=${redirect}`);
        } else {
          setSrc(`${service.url}${service.entryPath}`);
        }
      })
      .catch(() => { if (!cancelled) setSrc(`${service.url}${service.entryPath}`); });
    return () => { cancelled = true; };
  }, [service]);

  return (
    <div className="embed-page">
      <EmbedBox label={`Memuat ${service.name}`} loaded={loaded}>
        {src && <iframe src={src} title={service.name} onLoad={() => setLoaded(true)} />}
      </EmbedBox>
    </div>
  );
}
