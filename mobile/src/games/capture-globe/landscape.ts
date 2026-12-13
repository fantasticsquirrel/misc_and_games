import { StyleSheet, useWindowDimensions } from 'react-native';
import type { MapSize } from './gestures';

const railWidth = 240;
const gap = 8;
/** Compare fitted geography, not the area of its letterboxed canvas. Use
 * stable budgets for a heading, the turn card and map controls so selection
 * and opening history do not flip the layout or reset the camera. */
export function captureActionPlacement(space: MapSize, map: MapSize): 'below' | 'beside' {
  if (space.width < 480 || !space.height) return 'below';
  const bodyHeight = space.height - 64; // title, status and gap
  const controls = 48 + 5; // a row plus the GlobeMap gap
  const turnCard = 226; // identity, phases, guidance and up to two rows of actions
  const below = Math.min(space.width / map.width, (bodyHeight - 2 * controls - gap - turnCard) / map.height);
  const beside = Math.min((space.width - railWidth - gap) / map.width, (bodyHeight - controls) / map.height);
  return beside > below ? 'beside' : 'below';
}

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
  body: { flex: 1, minHeight: 0, gap, flexDirection: 'column' },
  beside: { flexDirection: 'row' },
  rail: { width: railWidth, maxWidth: '42%', alignSelf: 'stretch' },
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
