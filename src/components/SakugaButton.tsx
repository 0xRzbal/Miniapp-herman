import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

/**
 * Thin React wrapper around the vendored <sakuga-button> custom element
 * (public/sakuga/button.js — finktheartist/sakuga-vfx, single file, no deps).
 * The label is delivered via the element's default <slot>, so React children
 * (text, spinners) render straight into the manga button.
 */

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'sakuga-button': any;
    }
  }
}

// Bump when public/sakuga/button.js changes: the file is served immutable for 1y
// and the service worker caches /sakuga/ cache-first, so the URL must change.
const SAKUGA_VER = '6';
const SAKUGA_SRC = `/sakuga/button.js?v=${SAKUGA_VER}`;

let loadPromise: Promise<void> | null = null;

export function ensureSakugaLoaded(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = new Promise<void>((resolve) => {
    if (customElements.get('sakuga-button')) return resolve();
    const existing = document.querySelector<HTMLScriptElement>(`script[data-sakuga="button"][src="${SAKUGA_SRC}"]`);
    if (existing) {
      if (customElements.get('sakuga-button')) return resolve();
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => resolve());
      return;
    }
    const s = document.createElement('script');
    s.src = SAKUGA_SRC;
    s.dataset.sakuga = 'button';
    s.async = true;
    s.addEventListener('load', () => resolve());
    s.addEventListener('error', () => resolve());
    document.head.appendChild(s);
  });
  return loadPromise;
}

export interface SakugaButtonHandle {
  /** Play the "success" landing (check + glint) on the button. */
  done: () => void;
}

export interface SakugaButtonProps {
  variant?: 'primary' | 'secondary';
  onClick?: React.MouseEventHandler<HTMLElement>;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  children?: React.ReactNode;
  /** Extra DOM props (e.g. drag handlers from useCardDrag) forwarded to the element. */
  [key: string]: unknown;
}

const SakugaButton = forwardRef<SakugaButtonHandle, SakugaButtonProps>(function SakugaButton(
  { variant, children, onClick, disabled, className, style, ariaLabel, ...rest },
  ref,
) {
  const elRef = useRef<HTMLElement | null>(null);
  useImperativeHandle(ref, () => ({
    done: () => { (elRef.current as any)?.done?.(); },
  }), []);
  useEffect(() => { ensureSakugaLoaded(); }, []);
  // Untyped tag: custom elements aren't in the JSX intrinsic map.
  const Tag = 'sakuga-button' as unknown as React.FC<any>;
  return (
    <Tag
      ref={elRef as React.Ref<HTMLElement>}
      variant={variant === 'secondary' ? 'secondary' : undefined}
      disabled={disabled || undefined}
      className={className}
      style={style}
      aria-label={ariaLabel}
      onClick={onClick}
      {...(rest as Record<string, unknown>)}
    >
      {children}
    </Tag>
  );
});

export default SakugaButton;
