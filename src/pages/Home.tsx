import { useState, useEffect, useCallback, useRef } from 'react';
import { APP_NAME, APP_VERSION, embedServices } from '../config';
import { SkeletonStats } from '../components/Skeleton';
import { apiFetch } from '../lib/api';
import { openExternal, haptic, initDataHeader } from '../lib/telegram';
import SakugaButton from '../components/SakugaButton';
import SakugaToggle from '../components/SakugaToggle';
import { useIsDesktop, useDragOrder, useCardDrag, useFlipList } from '../lib/dragOrder';

/** Desktop card order — drag any card by its body onto another to swap positions. */
const TILE_IDS = ['hero', 'server', 'spec', 'system', 'overview', 'access'];

interface MiniappOnly { hub: boolean; mail: boolean; router: boolean; shot: boolean; nwc: boolean; worksta: boolean; }

interface SystemStats {
  cpu: { cores: number; usage: string; model: string };
  memory: { total: number; used: number; free: number; pct: string };
  disk: { total: number; used: number; available: number; pct: string };
  uptime: number;
  procUptime?: number;
  load?: number[];
  hostname: string;
  host?: { distro: string; kernel: string; arch: string; virt: string; hostname: string };
}

const VPS_INFO = {
  provider: 'Contabo', url: 'https://new.contabo.com', email: 'iqbal12963@gmail.com',
  plan: '1 Year VPS', expiryDate: new Date('2027-03-24T23:59:59'),
};

const fmtBytes = (b: number) => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(0) + ' MB' : (b / 1024).toFixed(0) + ' KB';
const fmtUptime = (s: number) => { const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`; };

function Spark({ data, color }: { data: number[]; color: string }) {
  if (data.length === 0) return null;
  // a single sample renders as a flat line so the graph is visible from the first poll
  const series = data.length === 1 ? [data[0], data[0]] : data;
  const w = 100, h = 22, n = series.length;
  const y = (v: number) => h - 2 - (Math.min(100, Math.max(0, v)) / 100) * (h - 4);
  const pts = series.map((v, i) => `${((i / (n - 1)) * w).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="metric-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={w} cy={y(series[n - 1])} r="1.8" fill={color} />
    </svg>
  );
}

function Bar({ label, value, pct, color, over, spark }: { label: string; value: string; pct: number; color: string; over?: boolean; spark?: number[] }) {
  return (
    <div className="metric">
      <div className="metric-head">
        <span className="metric-label">
          <i className="metric-dot" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
          {label}
        </span>
        <span className="metric-value" style={{ color }}>{value}</span>
      </div>
      <div className="metric-track">
        <div className={`metric-fill ${over ? ' over' : ''}`} style={{ width: `${Math.min(100, pct)}%`, background: color, boxShadow: `0 0 10px -2px ${color}` }} />
      </div>
      {spark && <Spark data={spark} color={color} />}
    </div>
  );
}

export default function Home() {
  const [status, setStatus] = useState<'online' | 'offline' | 'checking'>('checking');
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(new Date());
  const [access, setAccess] = useState<MiniappOnly>({ hub: false, mail: false, router: false, shot: false, nwc: false, worksta: false });
  const [accessLoading, setAccessLoading] = useState(true);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);

  // ── desktop card reordering (drag & drop, persisted) ──
  const isDesktop = useIsDesktop();
  const tileOrder = useDragOrder('hub-bento-order', TILE_IDS);
  const drag = useCardDrag(tileOrder, isDesktop);
  const bentoRef = useRef<HTMLDivElement | null>(null);
  useFlipList(bentoRef, tileOrder.order, isDesktop);

  const [statsError, setStatsError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pullY, setPullY] = useState(0);

  // ── rolling history for the metric sparklines (48 samples ≈ 24 min @30s) ──
  const HIST_KEY = 'hub-hist';
  const loadHist = (): { cpu: number[]; mem: number[]; disk: number[] } => {
    try {
      const raw = sessionStorage.getItem(HIST_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p?.cpu) && Array.isArray(p?.mem) && Array.isArray(p?.disk)) return p;
      }
    } catch { /* ignore */ }
    return { cpu: [], mem: [], disk: [] };
  };
  const histRef = useRef<{ cpu: number[]; mem: number[]; disk: number[] }>(loadHist());
  const [hist, setHist] = useState<{ cpu: number[]; mem: number[]; disk: number[] }>(histRef.current);
  const pushHistory = useCallback((d: SystemStats) => {
    const push = (arr: number[], v: number) => { if (!Number.isFinite(v)) return; arr.push(Math.min(100, Math.max(0, v))); if (arr.length > 48) arr.shift(); };
    push(histRef.current.cpu, parseFloat(d.cpu.usage));
    push(histRef.current.mem, parseFloat(d.memory.pct));
    push(histRef.current.disk, parseFloat(d.disk.pct));
    const snap = { cpu: [...histRef.current.cpu], mem: [...histRef.current.mem], disk: [...histRef.current.disk] };
    setHist(snap);
    try { sessionStorage.setItem(HIST_KEY, JSON.stringify(snap)); } catch { /* ignore */ }
  }, []);

  // ── per-service latency probe (no-cors: we only need time-to-response) ──
  const [lat, setLat] = useState<Record<string, number | 'timeout'>>({});
  const measureLatency = useCallback(async () => {
    const results = await Promise.all(embedServices.map(async (svc) => {
      const t0 = performance.now();
      try {
        await fetch(`${svc.url}${svc.entryPath}`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(6000) });
        return [svc.id, Math.round(performance.now() - t0)] as const;
      } catch { return [svc.id, 'timeout'] as const; }
    }));
    setLat(Object.fromEntries(results) as Record<string, number | 'timeout'>);
  }, []);
  useEffect(() => { measureLatency(); }, [measureLatency]);

  const check = useCallback(async () => {
    try {
      const res = await fetch('/api/health', { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        setStatus('online');
        setSyncedAt(new Date());
        try {
          const r = await fetch('/api/system', { signal: AbortSignal.timeout(6000) });
          if (r.ok) { const d = await r.json(); setStats(d); setStatsError(false); pushHistory(d); }
          else setStatsError(true);
        } catch { setStatsError(true); }
      } else setStatus('offline');
    } catch { setStatus('offline'); } finally { setReady(true); }
  }, [pushHistory]);

  useEffect(() => {
    check();
    const iv = setInterval(check, 30000);
    return () => clearInterval(iv);
  }, [check]);

  // ── pull to refresh (stats + access settings) ────────────────────────────
  const reloadAccess = useCallback(async () => {
    try {
      const s = await apiFetch<{ miniapp_only: MiniappOnly | boolean }>('/api/settings');
      const mo = s.miniapp_only;
      if (typeof mo === 'object' && mo !== null) setAccess({ hub: !!mo.hub, mail: !!mo.mail, router: !!mo.router, shot: !!mo.shot, nwc: !!mo.nwc, worksta: !!mo.worksta });
      else { const v = !!mo; setAccess({ hub: v, mail: v, router: v, shot: v, nwc: v, worksta: v }); }
    } catch {}
  }, []);

  const doRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await Promise.all([check(), reloadAccess(), measureLatency()]); } finally {
      setRefreshing(false);
      setPullY(0);
      haptic('light');
    }
  }, [check, reloadAccess, measureLatency]);

  const touchStart = useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const sc = (e.currentTarget as HTMLElement).closest('.app-content') as HTMLElement | null;
    if (sc && sc.scrollTop <= 0) touchStart.current = e.touches[0].clientY;
    else touchStart.current = null;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (touchStart.current === null || refreshing) return;
    const dy = e.touches[0].clientY - touchStart.current;
    if (dy > 0) setPullY(Math.min(84, dy * 0.45));
  };
  const onTouchEnd = () => {
    if (touchStart.current !== null && pullY > 46) doRefresh();
    else setPullY(0);
    touchStart.current = null;
  };

  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);

  useEffect(() => {
    apiFetch<{ miniapp_only: MiniappOnly | boolean }>('/api/settings')
      .then(s => {
        const mo = s.miniapp_only;
        if (typeof mo === 'object' && mo !== null) setAccess({ hub: !!mo.hub, mail: !!mo.mail, router: !!mo.router, shot: !!mo.shot, nwc: !!mo.nwc, worksta: !!mo.worksta });
        else { const v = !!mo; setAccess({ hub: v, mail: v, router: v, shot: v, nwc: v, worksta: v }); }
      })
      .catch(() => {})
      .finally(() => setAccessLoading(false));
  }, []);

  const toggleAccess = async (svc: keyof MiniappOnly) => {
    const prev = access;
    const next = { ...access, [svc]: !access[svc] };
    setAccess(next);
    try {
      await apiFetch('/api/settings', { method: 'POST', body: JSON.stringify({ key: 'miniapp_only', value: next }) });
    } catch {
      setAccess(prev);
    }
  };

  /** Open a service in the external browser, minting the embed cookie first when locked. */
  const openServiceExternal = useCallback(async (svc: { id: string; url: string; entryPath: string }) => {
    try {
      const r = await fetch(`/api/auth-token?service=${svc.id}`, { headers: initDataHeader() });
      const { token } = await r.json();
      if (token) {
        const redirect = encodeURIComponent(svc.entryPath || '/');
        openExternal(`https://miniapp-herman-bot.rzbal.xyz/internal/embed-auth?t=${token}&service=${svc.id}&redirect=${redirect}`);
        return;
      }
    } catch { /* fall through to the plain URL */ }
    openExternal(`${svc.url}${svc.entryPath}`);
  }, []);

  if (!ready) {
    return (
      <div className="bento" style={{ animation: 'fade-in 0.25s ease' }}>
        <div className="tile tile-hero"><SkeletonStats rows={2} /></div>
        <div className="tile tile-server"><SkeletonStats rows={3} /></div>
        <div className="tile tile-spec"><SkeletonStats rows={4} /></div>
      </div>
    );
  }

  const wibHour = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: 'numeric', hour12: false }).format(now), 10);
  const greeting = wibHour < 4 ? 'Selamat malam' : wibHour < 11 ? 'Selamat pagi' : wibHour < 15 ? 'Selamat siang' : wibHour < 19 ? 'Selamat sore' : 'Selamat malam';
  const cpuPct = stats ? parseFloat(stats.cpu.usage) : 0;
  const memPct = stats ? parseFloat(stats.memory.pct) : 0;
  const diskPct = stats ? parseFloat(stats.disk.pct) : 0;
  const daysLeft = Math.max(0, Math.ceil((VPS_INFO.expiryDate.getTime() - now.getTime()) / 86400000));
  const arch = stats?.host ? (stats.host.arch === 'x64' ? 'x86_64' : stats.host.arch) : '';
  const cpuShort = stats ? stats.cpu.model.replace(' Processor', '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim() : '';
  const daysColor = daysLeft <= 30 ? 'var(--ios-red)' : daysLeft <= 90 ? 'var(--ios-yellow)' : 'var(--ios-green)';

  // desktop drag-reorder: visual position via CSS grid `order`, saved in localStorage
  const tileProps = (id: string) => ({
    ...drag.handlersFor(id),
    'data-drag-id': id,
    className: drag.classesFor(id, `tile tile-${id}`),
    style: { order: tileOrder.order.indexOf(id) } as React.CSSProperties,
  });

  return (
    <div className="bento" ref={bentoRef} style={{ animation: 'spring-in 0.35s ease', transform: pullY ? `translateY(${pullY * 0.5}px)` : undefined, transition: touchStart.current === null ? 'transform 220ms ease' : undefined }}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
      onDragOver={(e) => { if (drag.draggingId) e.preventDefault(); }}>
      <div className={`pull-ind${refreshing ? ' spin' : ''}`} style={{ height: pullY, opacity: pullY > 4 || refreshing ? 1 : 0 }}>
        <span className="pull-spinner" />
        <span className="pull-txt">{refreshing ? 'memuat…' : pullY > 46 ? 'lepas untuk segarkan' : 'tarik ke bawah'}</span>
      </div>
      <div {...tileProps('hero')}>
        <div className="hero-top">
          <div>
            <h2>{greeting}</h2>
            <p>{APP_NAME}</p>
          </div>
          <div className="hero-right">
            <div className="hero-clock">
              <strong>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}</strong>
              <span>{now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })}</span>
            </div>
          </div>
        </div>
        {stats && (
          <div className="hero-chips">
            <span className="hero-chip"><i className="hc-dot" style={{ background: 'var(--m-blue)' }} />UP {fmtUptime(stats.uptime)}</span>
            <span className="hero-chip"><i className="hc-dot" style={{ background: status === 'online' ? 'var(--color-success, #4ade80)' : 'var(--m-danger)' }} />API {status === 'online' ? 'OK' : status === 'checking' ? '…' : 'DOWN'}</span>
            <span className="hero-chip"><i className="hc-dot" style={{ background: 'var(--m-amber)' }} />LOAD {stats.load ? stats.load[0].toFixed(2) : '…'}</span>
            <span className="hero-chip"><i className="hc-dot" style={{ background: 'var(--m-accent)' }} />{stats.cpu.usage}% CPU</span>
          </div>
        )}
      </div>

      <div {...tileProps('server')}>
        <div className="tile-title">Server</div>
        <div className="list-item">
          <span className="list-item-label">Provider</span>
          <a href={VPS_INFO.url} target="_blank" rel="noopener noreferrer" className="list-item-value" style={{ textDecoration: 'none', color: 'var(--accent)' }}>{VPS_INFO.provider}</a>
        </div>
        <div className="list-item">
          <span className="list-item-label">Plan</span>
          <span className="list-item-value">{VPS_INFO.plan}</span>
        </div>
        <div className="list-item">
          <span className="list-item-label">Expires</span>
          <span className="list-item-value" style={{ color: daysColor }}>
            {VPS_INFO.expiryDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
        </div>
        <div className="renew-track">
          <div className="renew-fill" style={{ width: `${Math.min(100, 100 - (daysLeft / 365) * 100)}%`, background: daysColor }} />
        </div>
                <div className="renew-legend">
          <span>Mar 2026</span>
          <span className="renew-days" style={{ color: daysColor }}>{daysLeft} hari lagi</span>
        </div>
      </div>

      <div {...tileProps('spec')}>
        <div className="tile-title">Specs</div>
        <table className="spec-table">
          <tbody>
            <tr><th>CPU</th><td title={stats?.cpu.model || ''}>{stats ? `${cpuShort} · ${stats.cpu.cores} vCPU` : '...'}</td></tr>
            <tr><th>RAM</th><td>{stats ? fmtBytes(stats.memory.total) : '...'}</td></tr>
            <tr><th>Disk</th><td>{stats ? `${fmtBytes(stats.disk.total)} NVMe` : '...'}</td></tr>
            <tr><th>OS</th><td>{stats?.host ? stats.host.distro : '...'}</td></tr>
            <tr><th>Kernel</th><td>{stats?.host ? stats.host.kernel : '...'}</td></tr>
            <tr><th>Virt</th><td>{stats?.host ? `${stats.host.virt.toUpperCase()} · ${arch}` : '...'}</td></tr>
            <tr><th>Host</th><td>{stats?.host ? stats.host.hostname : '...'}</td></tr>
          </tbody>
        </table>
      </div>

      <div {...tileProps('system')}>
        <div className="tile-title">System</div>
        {statsError && stats && (
          <div className="tile-error">Statistik gagal disegarkan — data terakhir <button onClick={doRefresh}>coba lagi</button></div>
        )}
        {!stats && statsError ? (
          <div className="empty-inline">
            <strong>Metrik tidak tersedia</strong>
            <span>Server tidak merespons dalam 6 detik.</span>
            <button className="link-btn" onClick={doRefresh}>Coba lagi</button>
          </div>
        ) : stats ? (
          <div className="metric-list">
            <Bar label="CPU" value={`${stats.cpu.usage}%`} pct={cpuPct} color="var(--m-accent)" spark={hist.cpu} />
            <Bar label="Memory" value={`${fmtBytes(stats.memory.used)} / ${fmtBytes(stats.memory.total)}`} pct={memPct} color="var(--m-violet)" spark={hist.mem} />
            <Bar label="Disk" value={`${fmtBytes(stats.disk.used)} / ${fmtBytes(stats.disk.total)}`} pct={diskPct} color="var(--m-amber)" spark={hist.disk} />
          </div>
        ) : (
          <div className="metric-list">
            {[0, 1, 2].map(i => (
              <div className="metric" key={i}>
                <div className="metric-head">
                  <span className="skeleton skel-bar" style={{ width: i === 0 ? '32px' : i === 1 ? '54px' : '30px', height: '10px' }} />
                  <span className="skeleton skel-bar" style={{ width: '52px', height: '10px' }} />
                </div>
                <div className="metric-track">
                  <div className="skeleton" style={{ width: `${[38, 52, 74][i]}%`, height: '100%', borderRadius: '999px' }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div {...tileProps('overview')}>
        <div className="tile-title">Overview</div>
        <div className="mini-grid">
          <div className="mini-stat"><span>Uptime</span><strong>{stats ? fmtUptime(stats.uptime) : '…'}</strong></div>
          <div className="mini-stat">
            <span>API</span>
            <strong className="stat-live" title={syncedAt ? `Sinkron ${syncedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}` : 'Menunggu sinkron pertama'}>
              <i className={`live-dot ${status === 'online' ? 'on' : status === 'offline' ? 'off' : ''}`} />
              {status === 'online' ? 'OK' : status === 'checking' ? '…' : 'DOWN'}
            </strong>
          </div>
          <div className="mini-stat"><span>Load</span><strong>{stats?.load ? stats.load[0].toFixed(2) : '…'}</strong></div>
        </div>
      </div>

      <div {...tileProps('access')}>
        <div className="tile-title">Access Control<span>v{APP_VERSION}</span></div>
        {([
          { key: 'hub' as const, label: 'Telegram Only', desc: 'Hub refuses external browser access', url: 'miniapp-herman-bot.rzbal.xyz' },
        ]).map(svc => (
          <div key={svc.key} className="ac-row">
            <div className="ac-text">
              <div className="ac-label"><span className="ac-idx">01</span>{svc.label}</div>
              <div className="ac-desc">{svc.desc}</div>
              <SakugaButton className="ac-link-sakuga" ariaLabel={`Buka ${svc.url} di browser`}
                onClick={() => openExternal(`https://${svc.url}`)}>{svc.url}</SakugaButton>
            </div>
            <span className="acl-toggle">
              <SakugaToggle
                checked={!!access[svc.key]}
                onChange={() => toggleAccess(svc.key)}
                label={`${svc.label} access gate`}
                disabled={accessLoading}
              />
            </span>
          </div>
        ))}
        {embedServices.map(svc => {
          const open = () => { window.dispatchEvent(new CustomEvent('navigate', { detail: `embed-${svc.id}` })); };
          return (
            <div
              key={svc.id}
              className="ac-row ac-row-link"
              role="button"
              tabIndex={0}
              aria-label={`Buka ${svc.name}`}
              onClick={(e) => { if ((e.target as HTMLElement).closest('.acl-toggle')) return; open(); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
            >
              <div className="ac-text">
                <div className="ac-label"><span className="ac-idx">{String(2 + embedServices.indexOf(svc)).padStart(2, '0')}</span>{svc.name}</div>
                <div className="ac-desc">
                  {svc.desc}
                  <span className={`lat-chip ${typeof lat[svc.id] === 'number' ? (lat[svc.id] as number) < 400 ? 'ok' : (lat[svc.id] as number) < 1200 ? 'mid' : 'bad' : lat[svc.id] === 'timeout' ? 'bad' : ''}`}>
                    {lat[svc.id] === undefined ? '…' : lat[svc.id] === 'timeout' ? 'timeout' : `${lat[svc.id]}ms`}
                  </span>
                </div>
                <SakugaButton className="ac-link-sakuga" ariaLabel={`Buka ${svc.name} di browser`}
                  onClick={(e: React.MouseEvent) => { e.stopPropagation(); openServiceExternal(svc); }}>{svc.url.replace('https://','')}{svc.entryPath}</SakugaButton>
              </div>
              <span className="acl-toggle" onClick={(e) => e.stopPropagation()}>
                <SakugaToggle
                  checked={!!access[svc.id as keyof MiniappOnly]}
                  onChange={() => toggleAccess(svc.id as keyof MiniappOnly)}
                  label={`${svc.name} access gate`}
                  disabled={accessLoading}
                />
              </span>
            </div>
          );
        })}
      </div>

      <div className="hub-foot">
        {isDesktop && (
          <button className="foot-reset" type="button" onClick={() => { tileOrder.reset(); haptic('light'); }}
            title="Kembalikan urutan kartu ke default">reset urutan</button>
        )}
        rzbal hub · v{APP_VERSION} · asia/jakarta <span className="hub-blink">▮</span>
      </div>
    </div>
  );
}
