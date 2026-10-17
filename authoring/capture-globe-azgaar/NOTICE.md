# Azgaar / EDURPG attribution

The geography exports and preview images produced by this directory are generated derivative materials from Azgaar Fantasy Map Generator code executed from:

- repository: `https://github.com/fantasticsquirrel/EDURPG.git`
- pinned commit: `df28d5bc781614ec97fa6165337239b2ec011966`
- `package.json` version: `1.114.1`
- in-tree browser runtime version: `1.114.2`
- original author: Max Haniyeu (Azgaar)
- license: MIT

The complete pinned license is included as `LICENSE-AZGAAAR-FMG.txt`.

No upstream runtime source is vendored here. `reproduce.sh` fetches it into `/tmp`; Vite and Playwright execute that unmodified checkout. `capture.mjs`, `geography-format.mjs`, `validate.mjs`, the candidate settings, neutral rendering, and the portable export schema are local wrapper work. No code or generated data from the read-only HSRPG3 approximation is reused.
