import { StyleSheet, useWindowDimensions } from 'react-native';

/** Portrait phones cannot fit the inline header/actions and retain usable map
 * height. Share the map-first choice across the app shell and local/LAN screens;
 * portrait tablets retain their inline panels. The historical hook name remains
 * for callers, but overlay layout is not orientation-only. */
export function captureUsesOverlayLayout(width:number,height:number) {
  return width < 600 || width >= 480 && width > height;
}
export function useCaptureLandscape() {
  const { width, height } = useWindowDimensions();
  return captureUsesOverlayLayout(width,height);
}

export const captureLandscapeStyles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, backgroundColor: '#122e31' },
  fill: { flex: 1, minHeight: 0, gap: 0 },
  hud: { position: 'absolute', top: 8, left: 8, zIndex: 2, maxWidth: '68%', minHeight: 48,
    paddingVertical: 7, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1,
    borderColor: '#ded9bb66', backgroundColor: '#112b2bD9', justifyContent: 'center' },
  narrowHud: { maxWidth: '44%' },
  narrowMenu: { maxWidth: '48%' },
  narrowActions: { maxWidth: '48%' },
  title: { fontSize: 14, lineHeight: 18, fontWeight: '900', color: '#fff9e8' },
  status: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: '#e0e8dd' },
  menu: { position: 'absolute', top: 8, right: 8, zIndex: 2 },
  actions: { position: 'absolute', right: 8, bottom: 8, zIndex: 2 },
  notice: { position: 'absolute', top: 70, left: 8, right: 8, zIndex: 2,
    padding: 8, borderRadius: 10, backgroundColor: '#fff1d8ee', color: '#622718', fontSize: 13, lineHeight: 17 },
});
