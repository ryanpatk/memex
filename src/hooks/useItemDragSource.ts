import { useEffect } from 'react';
import { useAppStore } from '../store';
import { ITEM_DRAG_TYPE, dragGhostLabel, endsItemDrag, resolveDragKeys } from '../utils/itemDrag';
import { POINTER_TRAY_DROP_EVENT, POINTER_TRAY_HOVER_EVENT } from '../components/cards/DropTray';
import { POINTER_BUILDER_DROP_EVENT, POINTER_BUILDER_HOVER_EVENT } from '../components/decks/DeckBuilderPanel';

const POINTER_DRAG_THRESHOLD = 8;
const TOUCH_HOLD_MS = 320;

/**
 * Installs the one listener that turns a drag starting on an item (any
 * element with `data-item-key`, or `data-drag-keys` for a gallery) into a
 * drag of item keys: the item, or the whole selection when the item is in
 * it. Works from anywhere on the card (native HTML5 drag on desktop mouse,
 * plus a pointer-event drag with movement threshold on touch and as a
 * fallback when native drag doesn't start). Mounted once by the shell.
 */
export function useItemDragSource() {
  useEffect(() => {
    let ghost: HTMLElement | null = null;
    let sources: HTMLElement[] = [];
    // Which drag the pending “begin” belongs to (a timer from an earlier drag never starts this one)
    let dragSeq = 0;

    // Pointer-based drag state (touch hold + move, or fallback when native drag doesn't engage)
    let ptr: {
      id: number;
      type: string;
      el: HTMLElement;
      keys: string[];
      label: string;
      startX: number;
      startY: number;
      armed: boolean;
      active: boolean;
      holdTimer: ReturnType<typeof setTimeout> | null;
      lastTrayTarget: string | null;
      lastBuilderOver: boolean;
    } | null = null;

    const dispatchTrayHover = (target: string | null, clientY?: number) => {
      window.dispatchEvent(new CustomEvent(POINTER_TRAY_HOVER_EVENT, { detail: { target, clientY } }));
    };
    const dispatchBuilderHover = (over: boolean) => {
      window.dispatchEvent(new CustomEvent(POINTER_BUILDER_HOVER_EVENT, { detail: { over } }));
    };

    const makeGhost = (keys: string[], dragLabel: string | undefined, floating = false) => {
      const el = document.createElement('div');
      el.className = `memex-drag-ghost${keys.length > 1 ? ' is-stack' : ''}`;
      el.setAttribute('aria-hidden', 'true');
      if (floating) {
        el.style.position = 'fixed';
        el.style.left = '0';
        el.style.top = '0';
        el.style.pointerEvents = 'none';
        el.style.zIndex = '9999';
      }
      const label = document.createElement('span');
      label.className = 'memex-drag-ghost-label';
      label.textContent = dragGhostLabel(keys, dragLabel);
      el.append(label);
      if (keys.length > 1) {
        const count = document.createElement('span');
        count.className = 'memex-drag-ghost-count';
        count.textContent = String(keys.length);
        el.prepend(count);
      }
      document.body.append(el);
      return el;
    };

    const clearPointer = () => {
      if (!ptr) return;
      if (ptr.holdTimer) clearTimeout(ptr.holdTimer);
      if (ptr.active) {
        dispatchTrayHover(null);
        dispatchBuilderHover(false);
      }
      ptr = null;
    };

    const cleanup = () => {
      clearPointer();
      sources.forEach((el) => el.classList.remove('is-drag-source'));
      sources = [];
      ghost?.remove();
      ghost = null;
      document.documentElement.classList.remove('is-item-dragging');
      if (useAppStore.getState().itemDrag) useAppStore.getState().setItemDrag(null);
    };

    const resolveElementKeys = (el: HTMLElement): string[] => {
      const own = el.dataset.dragKeys ? el.dataset.dragKeys.split(',') : [el.dataset.itemKey ?? ''];
      const state = useAppStore.getState();
      return resolveDragKeys(own, { active: state.selectionMode, keys: state.selectedItemKeys });
    };

    const markDragActive = (el: HTMLElement, keys: string[]) => {
      document.documentElement.classList.add('is-item-dragging');
      sources = keys.flatMap((key) =>
        Array.from(document.querySelectorAll<HTMLElement>(`[data-item-key="${CSS.escape(key)}"]`)),
      );
      if (el.dataset.dragKeys) sources.push(el);
      sources.forEach((source) => source.classList.add('is-drag-source'));
      useAppStore.getState().setItemDrag({ keys });
    };

    const onDragStart = (event: DragEvent) => {
      // Native HTML5 drag took over: cancel any pending pointer drag
      clearPointer();
      const node = event.target;
      const start = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
      if (!start || !event.dataTransfer) return;
      // Dragging text out of a field stays a text drag
      if (start.closest('input, textarea, [contenteditable="true"]')) return;
      const el = start.closest<HTMLElement>('[data-drag-keys], [data-item-key]');
      if (!el) return;

      const keys = resolveElementKeys(el);
      if (keys.length === 0) return;

      event.dataTransfer.setData(ITEM_DRAG_TYPE, JSON.stringify(keys));
      // Our own draggable elements: filing copies into a deck. Native link and
      // image drags keep the browser's own effects so they still work elsewhere.
      if (start === el || !start.closest('a, img')) {
        event.dataTransfer.effectAllowed = 'copy';
        if (!event.dataTransfer.types.includes('text/plain')) {
          event.dataTransfer.setData('text/plain', el.dataset.dragLabel ?? '');
        }
      }

      cleanup();
      ghost = makeGhost(keys, el.dataset.dragLabel, false);
      event.dataTransfer.setDragImage(ghost, 14, 14);

      const seq = ++dragSeq;
      let begun = false;
      const begin = () => {
        if (begun || seq !== dragSeq) return;
        begun = true;
        ghost?.remove();
        ghost = null;
        markDragActive(el, keys);
      };
      requestAnimationFrame(begin);
      window.setTimeout(begin, 80);
    };

    const onEnd = () => {
      dragSeq += 1;
      if (useAppStore.getState().itemDrag || sources.length || ptr?.active) cleanup();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      // Touch uses hold + movement threshold so normal vertical scrolling still works;
      // mouse uses native HTML5 dragstart (which fires from anywhere on the card,
      // including over .mc-card-pic-shield).
      if (event.pointerType !== 'touch') return;
      const target = event.target as HTMLElement | null;
      if (!target || target.closest('input, textarea, button, [contenteditable="true"], .mc-tray, .mc-builder-tray, .mc-builder-panel')) return;
      const el = target.closest<HTMLElement>('[data-drag-keys], [data-item-key]');
      if (!el) return;
      const keys = resolveElementKeys(el);
      // Drop tray only opens for links
      if (!keys.some((k) => k.startsWith('link:'))) return;

      clearPointer();
      const state = {
        id: event.pointerId,
        type: event.pointerType,
        el,
        keys,
        label: el.dataset.dragLabel ?? '',
        startX: event.clientX,
        startY: event.clientY,
        armed: false,
        active: false,
        holdTimer: null as ReturnType<typeof setTimeout> | null,
        lastTrayTarget: null as string | null,
        lastBuilderOver: false,
      };
      state.holdTimer = setTimeout(() => {
        if (ptr !== state) return;
        state.armed = true;
        navigator.vibrate?.(6);
      }, TOUCH_HOLD_MS);
      ptr = state;
    };

    const hitTargets = (x: number, y: number) => {
      const stack = document.elementsFromPoint(x, y);
      let trayTarget: string | null = null;
      let builderOver = false;
      for (const el of stack) {
        if (!trayTarget) {
          const hit = (el as HTMLElement).closest?.<HTMLElement>('[data-tray-target]');
          if (hit?.dataset.trayTarget) trayTarget = hit.dataset.trayTarget;
        }
        if (!builderOver && (el as HTMLElement).closest?.('[data-builder-drop]')) {
          builderOver = true;
        }
      }
      return { trayTarget, builderOver };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (ptr && event.pointerId === ptr.id) {
        const dx = event.clientX - ptr.startX;
        const dy = event.clientY - ptr.startY;
        const dist = Math.hypot(dx, dy);
        if (!ptr.armed) {
          // Moved before the touch hold completed: normal scroll
          if (dist > POINTER_DRAG_THRESHOLD) clearPointer();
          return;
        }
        if (!ptr.active) {
          if (dist < POINTER_DRAG_THRESHOLD) return;
          ptr.active = true;
          ghost = makeGhost(ptr.keys, ptr.label, true);
          markDragActive(ptr.el, ptr.keys);
        }
        event.preventDefault();
        if (ghost) ghost.style.transform = `translate3d(${Math.round(event.clientX + 12)}px, ${Math.round(event.clientY - 24)}px, 0)`;
        const { trayTarget, builderOver } = hitTargets(event.clientX, event.clientY);
        if (trayTarget !== ptr.lastTrayTarget || trayTarget !== null) {
          ptr.lastTrayTarget = trayTarget;
          dispatchTrayHover(trayTarget, event.clientY);
        }
        if (builderOver !== ptr.lastBuilderOver) {
          ptr.lastBuilderOver = builderOver;
          dispatchBuilderHover(builderOver);
        }
        return;
      }
      if (endsItemDrag(event)) onEnd();
    };

    const onPointerUpOrCancel = (event: PointerEvent) => {
      if (!ptr || event.pointerId !== ptr.id) return;
      const current = ptr;
      const wasActive = current.active;
      const { trayTarget, builderOver } = wasActive
        ? hitTargets(event.clientX, event.clientY)
        : { trayTarget: null, builderOver: false };
      cleanup();
      if (!wasActive || event.type === 'pointercancel') return;
      if (trayTarget) {
        window.dispatchEvent(new CustomEvent(POINTER_TRAY_DROP_EVENT, { detail: { target: trayTarget, keys: current.keys } }));
      } else if (builderOver) {
        window.dispatchEvent(new CustomEvent(POINTER_BUILDER_DROP_EVENT, { detail: { keys: current.keys } }));
      }
    };

    const onTouchMove = (event: TouchEvent) => {
      if (ptr?.active) event.preventDefault();
    };

    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragend', onEnd);
    document.addEventListener('drop', onEnd);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUpOrCancel);
    document.addEventListener('pointercancel', onPointerUpOrCancel);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      document.removeEventListener('dragstart', onDragStart);
      document.removeEventListener('dragend', onEnd);
      document.removeEventListener('drop', onEnd);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUpOrCancel);
      document.removeEventListener('pointercancel', onPointerUpOrCancel);
      document.removeEventListener('touchmove', onTouchMove);
      cleanup();
    };
  }, []);
}
