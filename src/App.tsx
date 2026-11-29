import { useState, useEffect, lazy, Suspense, useCallback, useRef } from 'react';
import { tabs, projects, embedServices } from './config';
import type { ProjectConfig, EmbedService } from './config';
import Icon from './components/Icon';
import { haptic } from './lib/telegram';
import { applyTheme } from './lib/theme';
import type { IconName } from './components/Icon';
import Toast from './components/Toast';
import AuthModal from './components/AuthModal';
import ErrorBoundary from './components/ErrorBoundary';

const Home = lazy(() => import('./pages/Home'));
const MailPage = lazy(() => import('./pages/MailPage'));
const Tools = lazy(() => import('./pages/Tools'));
const Notes = lazy(() => import('./pages/Notes'));
const ProtectedPage = lazy(() => import('./pages/ProtectedPage'));
const EmbedPage = lazy(() => import('./pages/EmbedPage'));

function makeEmbedPage(service: EmbedService): React.FC {
  return function EmbedPageWrapper() {
    return <EmbedPage service={service} onBack={() => { window.dispatchEvent(new CustomEvent('navigate', { detail: 'apps' })); }} />;
  };
}

function AppsPage(): React.ReactElement {
  return (
    <div style={{ animation: 'fade-in 0.3s ease' }}>
      <div className="apps-grid">
        {embedServices.map(svc => (
          <button key={svc.id} className="app-tile" onClick={() => { window.dispatchEvent(new CustomEvent('navigate', { detail: `embed-${svc.id}` })); }}>
            <span className="app-tile-icon"><Icon name={svc.icon as IconName} size={22} color="var(--accent)" /></span>
            <span className="app-tile-name">{svc.name}</span>
            <span className="app-tile-desc">{svc.desc}</span>
            <span className="app-tile-host">{svc.url.replace('https://','')}{svc.entryPath}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function makeProjectPage(project: ProjectConfig): React.FC {
  return function ProjectPageWrapper() { return <ProtectedPage project={project} />; };
}

const staticPages: Record<string, React.LazyExoticComponent<React.FC>> = {
  home: Home, mail: MailPage, tools: Tools, notes: Notes,
  apps: lazy(() => Promise.resolve({ default: AppsPage })),
};

function buildPageMap(): Record<string, React.LazyExoticComponent<React.FC>> {
  const map: Record<string, React.LazyExoticComponent<React.FC>> = { ...staticPages };
  for (const project of projects) {
    if (project.enabled) map[project.id] = lazy(() => Promise.resolve({ default: makeProjectPage(project) }));
  }
  for (const svc of embedServices) {
    map[`embed-${svc.id}`] = lazy(() => Promise.resolve({ default: makeEmbedPage(svc) }));
  }
  return map;
}

const pageMap = buildPageMap();
const VALID_TABS = new Set([...tabs.map(t => t.id), 'apps', ...embedServices.map(s => `embed-${s.id}`)]);

function getInitialTab(): string {
  const hash = window.location.hash.slice(1).toLowerCase();
  if (hash && VALID_TABS.has(hash)) return hash;
  const stored = localStorage.getItem('activeTab');
  if (stored && VALID_TABS.has(stored)) return stored;
  return tabs[0].id;
}

function LoadingFallback() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '50vh' }}>
      <div className="spinner" />
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState(getInitialTab);
  const [user, setUser] = useState<{ id: string; username: string; role: string } | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  useEffect(() => { applyTheme(); }, []);

  // Check for existing auth on mount
  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    const userData = localStorage.getItem('auth_user');
    if (token && userData) {
      try {
        setUser(JSON.parse(userData));
      } catch {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('auth_user');
      }
    }
  }, []);

  const handleLogin = useCallback((_userData: { id: string; username: string; role: string }, _token: string) => {
    setUser(_userData);
    setShowAuth(false);
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_user');
    setUser(null);
  }, []);

  const switchTab = useCallback((id: string) => {
    haptic('light');
    if (id === activeTabRef.current) {
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      scrollMemory.current[id] = 0;
      return;
    }
    setActiveTab(id);
    window.history.replaceState(null, '', `#${id}`);
    try { localStorage.setItem('activeTab', id); } catch {}
  }, []);

  useEffect(() => {
    const tg = (window as any).Telegram?.WebApp;
    if (tg) { tg.expand(); tg.ready(); tg.onEvent('viewportChanged', () => tg.expand()); }
    const setVH = () => { document.documentElement.style.setProperty('--vh', `${window.innerHeight * 0.01}px`); };
    setVH(); window.addEventListener('resize', setVH);
    return () => window.removeEventListener('resize', setVH);
  }, []);


  useEffect(() => {
    const onHashChange = () => {
      let hash = window.location.hash.slice(1).toLowerCase();
      if (hash === 'settings') hash = 'home'; // Settings merged into Home
      if (hash && VALID_TABS.has(hash)) { setActiveTab(hash); try { localStorage.setItem('activeTab', hash); } catch {} }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => { const detail = (e as CustomEvent).detail; if (detail && pageMap[detail]) switchTab(detail); };
    window.addEventListener('navigate', handler);
    return () => window.removeEventListener('navigate', handler);
  }, [switchTab]);

  const Page = pageMap[activeTab] || Home;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrollMemory = useRef<Record<string, number>>({});
  const prevTab = useRef(activeTab);

  // remember per-tab scroll position so switching tabs feels native
  const activeTabRef = useRef(activeTab);
  const restoring = useRef(false);
  activeTabRef.current = activeTab;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (restoring.current) return;
      scrollMemory.current[activeTabRef.current] = el.scrollTop;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (prevTab.current === activeTab || !el) return;
    const target = scrollMemory.current[activeTab] ?? 0;
    prevTab.current = activeTab;
    if (!target) { el.scrollTop = 0; return; }
    // content mounts (and fetches) lazily: keep re-applying until the page is tall enough
    restoring.current = true;
    let tries = 0;
    const restore = () => {
      el.scrollTop = target;
      const done = Math.abs(el.scrollTop - target) <= 2 || tries++ > 20;
      if (done) { restoring.current = false; return; }
      setTimeout(restore, 60);
    };
    requestAnimationFrame(restore);
  }, [activeTab]);

  return (
    <div className="app">
      <nav className="tab-bar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-logo">🐴</div>
          <div>
            <div className="sidebar-brand-name">rzbal Hub</div>
            <div className="sidebar-brand-sub">Operator Console</div>
          </div>
        </div>
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              className={`tab-item ${isActive ? 'active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              aria-label={tab.label}
              onClick={() => switchTab(tab.id)}
            >
              <span className="tab-icon">
                <Icon name={tab.icon as IconName} size={22} color={isActive ? 'var(--accent)' : 'var(--text-muted)'} />
              </span>
              <span className="tab-label">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="app-main">
        {/* Header with user info */}
        {user && (
          <div className="app-header">
            <div className="app-header-left">
              <Icon name="settings" size={16} color="var(--text-muted)" />
              <span className="app-header-user">{user.username}</span>
              <span className="app-header-role">{user.role}</span>
            </div>
            <button className="app-header-logout" onClick={handleLogout}>Logout</button>
          </div>
        )}

        <main className="app-content" ref={scrollRef}>
          <h1 className="sr-only">rzbal Hub</h1>
          <ErrorBoundary>
            <Suspense fallback={<LoadingFallback />}>
              <div key={activeTab} className="page-transition">
                <Page />
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Auth Modal */}
      {showAuth && <AuthModal onLogin={handleLogin} />}

      <Toast />
    </div>
  );
}
