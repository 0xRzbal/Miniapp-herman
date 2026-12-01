import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

/**
 * Desktop-only card reordering.
 *
 * `useIsDesktop` gates the `draggable` attribute so touch scrolling on mobile is
 * never hijacked by HTML5 drag events (the mobile layout is intentionally frozen).
 *
 * `useDragOrder` keeps an ordered id list, persists it to localStorage, and — for
 * lists whose members arrive asynchronously (tool registry) — merges: known saved
 * ids keep their saved position, unknown ids append at the end in default order.
 */
export function useIsDesktop(minWidth = 900): boolean {
  const query = `(min-width: ${minWidth}px)`;
  const [is, setIs] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setIs(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return is;
}

export function useDragOrder(key: string, ids: string[]) {
  const idKey = ids.join('|');
  const idsRef = useRef(ids);
  idsRef.current = ids;

  const [order, setOrder] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const known = parsed.filter((x): x is string => typeof x === 'string' && idsRef.current.includes(x));
          const missing = idsRef.current.filter(x => !known.includes(x));
          if (known.length) return [...known, ...missing];
        }
      }
    } catch { /* ignore */ }
    return idsRef.current;
  });

  // Re-sync when the member set changes (e.g. the tool registry finishes loading).
  useEffect(() => {
    setOrder(prev => {
      const known = prev.filter(x => idsRef.current.includes(x));
      const missing = idsRef.current.filter(x => !known.includes(x));
      const next = [...known, ...missing];
      return next.join('|') === prev.join('|') ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idKey]);

  const move = useCallback((fromId: string, toId: string) => {
    if (!fromId || !toId || fromId === toId) return;
    setOrder(prev => {
      const from = prev.indexOf(fromId);
      const to = prev.indexOf(toId);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      next.splice(from, 1);
      next.splice(to, 0, fromId);
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [key]);

  const reset = useCallback(() => {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
    setOrder(idsRef.current);
  }, [key]);

  return { order, move, reset };
}

export interface DragHandlers {
  draggable: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: (e: React.DragEvent) => void;
}

/** Elements that should never start a card drag (so clicks keep working). */
const NO_DRAG_SELECTOR = 'a, button, input, textarea, select, sakuga-toggle, .acl-toggle, .ac-link-sakuga';

/**
 * Wires one card into an order list. `draggingId` / `overId` drive the CSS state
 * classes; the dataTransfer payload is a fallback for browsers that clear dragover
 * state (the ref is authoritative inside one page).
 */
export function useCardDrag(order: ReturnType<typeof useDragOrder>, enabled: boolean) {
  const dragId = useRef<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const handlersFor = useCallback((id: string): DragHandlers => ({
    draggable: enabled,
    onDragStart: (e) => {
      const target = e.target as HTMLElement;
      if (target.closest(NO_DRAG_SELECTOR)) { e.preventDefault(); return; }
      dragId.current = id;
      setDraggingId(id);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
    },
    onDragOver: (e) => {
      if (!dragId.current || dragId.current === id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOverId(id);
    },
    onDragLeave: (e) => {
      const next = e.relatedTarget as HTMLElement | null;
      if (!next || !(e.currentTarget as HTMLElement).contains(next)) {
        setOverId(cur => (cur === id ? null : cur));
      }
    },
    onDrop: (e) => {
      e.preventDefault();
      const from = dragId.current || e.dataTransfer.getData('text/plain');
      dragId.current = null;
      setDraggingId(null);
      setOverId(null);
      if (from) order.move(from, id);
    },
    onDragEnd: () => { dragId.current = null; setDraggingId(null); setOverId(null); },
  }), [enabled, order]);

  const stateFor = useCallback((id: string) => ({
    dragging: draggingId === id,
    over: overId === id && draggingId !== null && draggingId !== id,
  }), [draggingId, overId]);

  const classesFor = useCallback((id: string, base: string) => {
    const s = stateFor(id);
    return `${base}${s.dragging ? ' dragging' : ''}${s.over ? ' drop-target' : ''}`;
  }, [stateFor]);

  return { handlersFor, stateFor, classesFor, draggingId, overId };
}

/** Sorted-by-saved-order helper for keyed lists. */
export function applyOrder<T>(items: T[], order: string[], getId: (item: T) => string): T[] {
  const idx = new Map(order.map((id, i) => [id, i]));
  return [...items].sort((a, b) => (idx.get(getId(a)) ?? 1e6) - (idx.get(getId(b)) ?? 1e6));
}

export function useOrderedList<T>(items: T[], order: string[], getId: (item: T) => string): T[] {
  return useMemo(() => applyOrder(items, order, getId), [items, order, getId]);
}

/**
 * FLIP animation for grid reorders: when `order` changes, every card whose DOM
 * position moved slides from its old spot to the new one instead of snapping.
 * Cards must carry `data-drag-id`; the container is measured once per render.
 */
export function useFlipList(containerRef: React.RefObject<HTMLElement | null>, order: string[], enabled = true) {
  const prev = useRef<Map<string, DOMRect>>(new Map());
  const version = order.join('|');

  useLayoutEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-drag-id]'));
    const next = new Map<string, DOMRect>();

    for (const node of nodes) {
      const id = node.dataset.dragId || '';
      const after = node.getBoundingClientRect();
      next.set(id, after);
      const before = prev.current.get(id);
      if (!before) continue;
      if (node.classList.contains('dragging')) continue;
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      node.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 300, easing: 'cubic-bezier(.2,.7,.3,1)' },
      );
    }
    prev.current = next;
  }, [version, enabled, containerRef]);
}
