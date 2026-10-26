# Capture the Globe hub icon

Local source-only change after `28f0c505c99d68b985caa96a3fc0071484bd91b3`.
The user's hold on pushes, merges, APK/host builds and release artifacts remains in force.

## Implementation

- Replaces the oval containing six rotated rectangles with an original, code-native SVG globe: simplified recognizable land, territory divisions, and a planted capture pennant.
- Keeps the Hub's khaki, olive, gold and rust family. The dark coastlines and pale territory divisions each have at least 3:1 contrast against every land color. The silhouette and borders, not color alone, communicate the artwork.
- `CaptureGlobeIcon.tsx` is the single artwork source; the default 164px image fits the existing 190px Hub art area. No bitmap, font glyph, external image, new dependency, gameplay map or app-launcher icon is involved.
- `PreviewCaptureGlobe.tsx` is decorative, hidden from screen readers, and does not intercept touches. The existing title and Play button continue to label the card.
- The registry uses this preview and the accurate existing setup metadata, **2–8 players · 4 maps · 5 AI levels**. The old preview and its unused styles were removed from `Screen.tsx`; gameplay code was not changed.

## Verification

- Focused native/Jest checks: **3 suites / 32 tests passed**. Includes square scaling at 48/64/128/164px, land/flag presence, contrast, accessibility/touch isolation, actual Hub registry wiring, and launch/return navigation.
- Final full mobile source/Jest regression run: **106 suites / 1,727 tests passed** (including the accumulated landscape and turn-feedback changes).
- A focused strict TypeScript `--noEmit --skipLibCheck` pass covers both artwork components and their unit test. No build artifacts are emitted.
- The integrated bounded mobile declaration-contract `tsc --noEmit` check also passed, using `skipLibCheck` and the existing independently checked Capture declarations via a temporary paths override. The temporary config was removed. This does not claim the whole-mobile source-expanding check passed.
- `git diff --check` passed.
- Exact artwork JSX was rendered to SVG primitives and PNG at 48, 64, 128 and 164px and visually inspected. All sizes retain a recognizable globe and flag; the larger sizes show territory detail.

```sh
npm test --workspace mobile -- --runTestsByPath \
  src/games/capture-globe/CaptureGlobeIcon.test.tsx \
  src/App.captureIcon.test.tsx src/App.test.tsx

node --max-old-space-size=512 node_modules/typescript/bin/tsc \
  --noEmit --skipLibCheck --strict --noUncheckedIndexedAccess --jsx react-jsx \
  --target ES2022 --moduleResolution bundler --module ESNext --types jest \
  --allowSyntheticDefaultImports \
  mobile/src/games/capture-globe/CaptureGlobeIcon.tsx \
  mobile/src/games/capture-globe/PreviewCaptureGlobe.tsx \
  mobile/src/games/capture-globe/CaptureGlobeIcon.test.tsx

# Requires the QA environment's sharp package (as other vector QA scripts do).
node qa/capture-hub-icon-preview.cjs
```

## Preview provenance and remaining gates

The PNG preview is generated from the actual `CaptureGlobeIcon.tsx` JSX, mapping only SVG primitives into static SVG. It is **artwork, not a browser or native-device screenshot**. The script writes isolated preview output to ignored `evidence/capture-hub-icon/` by default, or `CAPTURE_ICON_OUTPUT`; it does not export the app or touch release artifacts.

No browser export, APK, host package, push, merge, publication or OS setting change was performed. The existing whole-mobile source-expansion memory limit and supported-browser/device QA gates are unchanged. Before an authorized release, verify the artwork in the real Hub on Android alongside the accumulated gameplay changes.
