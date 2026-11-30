import React, { useEffect, useRef } from 'react';
import { ensureSakugaLoaded } from './SakugaButton';

/**
 * Thin React wrapper around the vendored <sakuga-toggle> custom element
 * (public/sakuga/button.js — finktheartist/sakuga-vfx, 43-frame drawn flip).
 * The element is a form-associated switch: it exposes `.checked` and fires a
 * bubbling `change` event, so React state is driven through that listener.
 */

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'sakuga-toggle': any;
    }
  }
}

export interface SakugaToggleProps {
  checked: boolean;
  onChange?: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export default function SakugaToggle({ checked, onChange, label, disabled, className, style }: SakugaToggleProps) {
  const elRef = useRef<HTMLElement | null>(null);

  // Load the bundle, then push the attribute once the element is upgraded —
  // setting `.checked` before upgrade would create an own property that shadows
  // the class accessor.
  useEffect(() => {
    let live = true;
    const apply = () => {
      const el = elRef.current as any;
      if (!live || !el) return;
      if (!!checked !== !!el.checked) el.checked = !!checked;
    };
    if (customElements.get('sakuga-toggle')) apply();
    else ensureSakugaLoaded().then(apply);
    return () => { live = false; };
  }, [checked]);

  useEffect(() => {
    const el = elRef.current as any;
    if (!el) return;
    const handler = () => onChange?.(!!el.checked);
    el.addEventListener('change', handler);
    return () => el.removeEventListener('change', handler);
  }, [onChange]);

  useEffect(() => {
    const el = elRef.current as any;
    if (el) el.disabled = !!disabled;
  }, [disabled]);

  const Tag = 'sakuga-toggle' as unknown as React.FC<any>;
  return (
    <Tag
      ref={elRef as React.Ref<HTMLElement>}
      checked={checked ? '' : undefined}
      disabled={disabled || undefined}
      label={label}
      className={className}
      style={style}
    />
  );
}
