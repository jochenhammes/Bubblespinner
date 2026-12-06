// Unified mouse / touch / pen input via Pointer Events, plus keyboard.
export const keys = { left: false, right: false };

// Only the first finger aims; a second finger (camera gesture in 3D) cancels the shot.
export function bindInput(canvas, api) {
  let active = null; // { id, mode: 'aim' | 'swap' | 'cancel' }
  const down = new Set();

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    down.add(e.pointerId);
    if (!api.canPlay()) return;
    e.preventDefault();
    if (down.size > 1) {
      if (active) active.mode = 'cancel';
      return;
    }
    api.unlock();
    const p = api.toVirtual(e.clientX, e.clientY);
    if (api.isOnNext(p)) {
      active = { id: e.pointerId, mode: 'swap' };
      api.swap();
      return;
    }
    active = { id: e.pointerId, mode: 'aim' };
    canvas.setPointerCapture?.(e.pointerId);
    api.aimAt(p);
  });

  canvas.addEventListener('pointermove', e => {
    if (!api.canPlay()) return;
    const aiming = active && active.id === e.pointerId && active.mode === 'aim';
    if (aiming || (e.pointerType === 'mouse' && !active)) {
      api.aimAt(api.toVirtual(e.clientX, e.clientY));
    }
  });

  const end = fire => e => {
    down.delete(e.pointerId);
    if (!active || active.id !== e.pointerId) return;
    const wasAim = active.mode === 'aim';
    active = null;
    if (fire && wasAim && api.canPlay()) {
      api.aimAt(api.toVirtual(e.clientX, e.clientY));
      api.fire();
    }
  };
  canvas.addEventListener('pointerup', end(true));
  canvas.addEventListener('pointercancel', end(false));
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  window.addEventListener('keydown', e => {
    if (e.target instanceof HTMLElement && e.target.closest('button, input')) {
      if (e.code === 'Enter' || e.code === 'Space') return;
    }
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': keys.left = true; break;
      case 'ArrowRight': case 'KeyD': keys.right = true; break;
      case 'Space': case 'ArrowUp': case 'KeyW':
        e.preventDefault(); api.unlock(); if (api.canPlay()) api.fire(); break;
      case 'KeyX': case 'ShiftLeft': case 'ShiftRight': case 'ArrowDown': case 'KeyS':
        if (api.canPlay()) api.swap(); break;
      case 'KeyP': case 'Escape': api.togglePause(); break;
      case 'Enter': api.unlock(); api.enter(); break;
      case 'KeyM': api.toggleMute(); break;
      default: return;
    }
  });
  window.addEventListener('keyup', e => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  });
  window.addEventListener('blur', () => { keys.left = keys.right = false; });

  // iOS: suppress pinch / double-tap zoom gestures.
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
}
