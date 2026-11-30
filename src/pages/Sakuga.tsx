import React, { useEffect, useRef, useState } from 'react';
import { openExternal } from '../lib/telegram';

/**
 * Sakuga VFX gallery — dark edition.
 * Components are the single-file custom elements from finktheartist/sakuga-vfx,
 * vendored under /sakuga/*.js and themed via --sk-* overrides (see App.css).
 */

const SCRIPTS = [
  'button', 'toggle', 'slider', 'checkbox', 'radio', 'input',
  'tabs', 'progress', 'rating', 'toast', 'tooltip',
];

let loadPromise: Promise<void> | null = null;

function loadSakuga(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = Promise.all(
    SCRIPTS.map(
      (id) =>
        new Promise<void>((resolve) => {
          const tag = `sakuga-${id}`;
          if (customElements.get(tag)) return resolve();
          const existing = document.querySelector<HTMLScriptElement>(`script[data-sakuga="${id}"]`);
          if (existing) {
            existing.addEventListener('load', () => resolve());
            existing.addEventListener('error', () => resolve());
            if (customElements.get(tag)) resolve();
            return;
          }
          const s = document.createElement('script');
          s.src = `/sakuga/${id}.js`;
          s.dataset.sakuga = id;
          s.async = true;
          s.addEventListener('load', () => resolve());
          s.addEventListener('error', () => resolve());
          document.head.appendChild(s);
        }),
    ),
  ).then(() => undefined);
  return loadPromise;
}

interface Item {
  id: string;
  tag: string;
  name: string;
  how: string;
  html: string;
  wide?: boolean;
  row?: boolean;
}

const ITEMS: Item[] = [
  { id: 'button', tag: 'sakuga-button', name: 'Tombol utama', how: 'Klik dia.', html: '<sakuga-button data-demo="primary">Konfirmasi</sakuga-button>' },
  { id: 'button', tag: 'sakuga-button', name: 'Tombol sekunder', how: 'Klik dia.', html: '<sakuga-button variant="secondary">Batal</sakuga-button>' },
  { id: 'toggle', tag: 'sakuga-toggle', name: 'Toggle', how: 'Balikkan, lalu balikkan lagi.', html: '<sakuga-toggle label="Notifikasi"></sakuga-toggle>' },
  { id: 'slider', tag: 'sakuga-slider', name: 'Slider', how: 'Geser cepat, lalu lepas saat masih bergerak.', html: '<sakuga-slider value="30" label="Volume"></sakuga-slider>' },
  { id: 'checkbox', tag: 'sakuga-checkbox', name: 'Checkbox', how: 'Centang dia.', html: '<sakuga-checkbox>Ingat saya</sakuga-checkbox>' },
  { id: 'radio', tag: 'sakuga-radio', name: 'Radio', how: 'Pilih yang lain.', html: '<sakuga-radio label="Paket"><option value="a" selected>Opsi A</option><option value="b">Opsi B</option></sakuga-radio>' },
  { id: 'input', tag: 'sakuga-input', name: 'Input teks', how: 'Klik lalu ketik.', html: '<sakuga-input label="Teks" placeholder="Ketik sesuatu"></sakuga-input>' },
  { id: 'tabs', tag: 'sakuga-tabs', name: 'Tabs', how: 'Pilih tab lain, atau pakai tombol panah.', html: '<sakuga-tabs label="Bagian"><option>Home</option><option>Profil</option><option>Pengaturan</option></sakuga-tabs>' },
  { id: 'progress', tag: 'sakuga-progress', name: 'Progress', how: 'Main sendiri dalam lonjakan. Klik buat mulai lagi.', html: '<sakuga-progress demo label="Memuat"></sakuga-progress>', wide: true },
  { id: 'rating', tag: 'sakuga-rating', name: 'Rating', how: 'Kasih lima.', html: '<sakuga-rating label="Rating"></sakuga-rating>' },
  { id: 'toast', tag: 'sakuga-toast', name: 'Toast', how: 'Tekan Simpan.', html: '<div class="toastwrap"><sakuga-button variant="secondary" data-demo="save">Simpan</sakuga-button><sakuga-toast></sakuga-toast></div>' },
  { id: 'tooltip', tag: 'sakuga-tooltip', name: 'Tooltip', how: 'Hover, focus, atau tap tombolnya.', html: '<sakuga-tooltip text="Petunjuk berguna!"></sakuga-tooltip>' },
];

export default function Sakuga(): React.ReactElement {
  const [ready, setReady] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadSakuga().then(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  // Wire the demo handlers once the custom elements are upgraded.
  useEffect(() => {
    if (!ready || !gridRef.current) return;
    const root = gridRef.current;
    const say = (card: Element, t: string) => {
      const line = card.querySelector('.sakuga-said');
      if (line) line.textContent = t;
    };
    root.querySelectorAll<HTMLElement>('.sakuga-card').forEach((card) => {
      if (card.dataset.wired) return;
      card.dataset.wired = '1';
      const toastEl = card.querySelector('sakuga-toast') as any;
      if (toastEl) {
        card.querySelector('[data-demo="save"]')?.addEventListener('click', () => toastEl.show?.('Berhasil disimpan!'));
        return;
      }
      const el = card.querySelector<HTMLElement>('.sakuga-stage > *');
      if (!el) return;
      const tag = el.tagName.toLowerCase();
      const anyEl = el as any;
      if (tag === 'sakuga-button' && el.dataset.demo === 'primary') {
        el.addEventListener('click', () => { say(card, 'Diklik'); setTimeout(() => anyEl.done?.(), 760); });
      } else if (tag === 'sakuga-button') {
        el.addEventListener('click', () => say(card, 'Diklik'));
      } else if (tag === 'sakuga-progress') {
        el.addEventListener('sakuga:done', () => say(card, 'sakuga:done'));
      } else if (tag === 'sakuga-tabs') {
        el.addEventListener('change', (e: Event) => say(card, `Tab: ${(e as CustomEvent).detail?.label ?? ''}`));
      } else if (tag === 'sakuga-slider') {
        el.addEventListener('change', () => say(card, `Nilai: ${anyEl.value}${el.getAttribute('unit') ?? '%'}`));
      } else if (tag === 'sakuga-toggle' || tag === 'sakuga-checkbox') {
        el.addEventListener('change', () => say(card, anyEl.checked ? 'on' : 'off'));
      } else {
        el.addEventListener('change', () => say(card, `Nilai: ${anyEl.value ?? ''}`));
      }
    });
  }, [ready]);

  return (
    <div className="sakuga-page" style={{ animation: 'fade-in 0.3s ease' }}>
      <header className="sakuga-head">
        <h1>Sakuga VFX</h1>
        <p className="sakuga-lede">
          Dua belas kontrol biasa yang bereaksi kayak anime: squash dan overshoot ala pegas,
          plus efek gambar (asap, ledakan, cipratan, tebasan) dengan huruf sound-effect manga.
          Semuanya satu file tanpa dependensi.
        </p>
        <div className="sakuga-links">
          <button type="button" className="sakuga-pill" onClick={() => openExternal('https://github.com/finktheartist/sakuga-vfx')}>
            Repo GitHub <span aria-hidden="true">↗</span>
          </button>
          <button type="button" className="sakuga-pill" onClick={() => openExternal('https://x.com/crtvTeknologist')}>
            @crtvTeknologist <span aria-hidden="true">↗</span>
          </button>
          <button type="button" className="sakuga-pill" onClick={() => openExternal('https://www.instagram.com/finktheartist/')}>
            @finktheartist <span aria-hidden="true">↗</span>
          </button>
        </div>
      </header>

      <div className="sakuga-grid" ref={gridRef}>
        {ITEMS.map((it, i) => (
          <section key={i} className={`sakuga-card${it.wide ? ' wide' : ''}`}>
            <h2>
              {it.name}
              <span>&lt;{it.tag}&gt;</span>
            </h2>
            <p className="sakuga-how">{it.how}</p>
            <div className={`sakuga-stage${it.row ? ' row' : ''}`} dangerouslySetInnerHTML={{ __html: it.html }} />
            <p className="sakuga-said" aria-live="polite" />
          </section>
        ))}
      </div>

      <p className="sakuga-note">
        Efek digambar di satu canvas di atas halaman dan mati otomatis untuk <code>prefers-reduced-motion</code>.
        Semua warna adalah variabel <code>--sk-*</code> yang bisa dioverride — halaman ini memakai tema gelap.
      </p>
    </div>
  );
}
