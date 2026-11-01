import { AccessibilityInfo, BackHandler, Platform, findNodeHandle } from 'react-native';

/** Native accessibility focus and DOM keyboard focus are different APIs. */
export function focusCaptureElement(target: unknown): boolean {
  if (target == null) return false;
  if (Platform.OS === 'web') {
    const element = target as HTMLElement;
    if (typeof element.focus !== 'function') return false;
    // Headings need programmatic focus without entering the normal Tab order.
    if (element.getAttribute?.('tabindex') == null && element.tabIndex < 0) element.setAttribute?.('tabindex', '-1');
    element.focus({preventScroll: true});
    return true;
  }
  const node = findNodeHandle(target as Parameters<typeof findNodeHandle>[0]);
  if (node == null) return false;
  AccessibilityInfo.setAccessibilityFocus(node);
  return true;
}

type WebBackStack = {handlers: Array<() => boolean>; keydown: (event: KeyboardEvent) => void};
const webBackStacks = new WeakMap<Document, WebBackStack>();

/** Escape follows native Back's most-recent-panel-first, non-submitting policy. */
export function subscribeCapturePanelBack(handle: () => boolean): () => void {
  if (Platform.OS === 'android') {
    const subscription = BackHandler.addEventListener('hardwareBackPress', handle);
    return () => subscription.remove();
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const target = document;
    let stack = webBackStacks.get(target);
    if (!stack) {
      const handlers: Array<() => boolean> = [];
      const keydown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        // React Native Web Modal owns Escape on keyup. Do not also mutate an
        // underlying nonmodal sheet during this keydown.
        if (target.querySelector('[role="dialog"][aria-modal="true"]')) return;
        for (const handler of [...handlers].reverse()) {
          if (handler()) { event.preventDefault(); event.stopPropagation(); break; }
        }
      };
      stack = {handlers, keydown}; webBackStacks.set(target, stack);
      target.addEventListener('keydown', keydown);
    }
    const subscription = () => handle();
    stack.handlers.push(subscription);
    return () => {
      const index = stack.handlers.indexOf(subscription);
      if (index < 0) return;
      stack.handlers.splice(index, 1);
      if (!stack.handlers.length) {
        target.removeEventListener('keydown', stack.keydown);
        webBackStacks.delete(target);
      }
    };
  }
  return () => {};
}

/** Return focus on dismissal, but never steal it back from deliberate map inspection. */
export function captureWebFocusRestorer(root: unknown): () => void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return () => {};
  const target = document;
  const previous = target.activeElement as HTMLElement | null;
  const panel = root as HTMLElement | null;
  return () => {
    if (previous?.isConnected && (target.activeElement === target.body || panel?.contains?.(target.activeElement))) {
      previous.focus?.({preventScroll: true});
    }
  };
}
