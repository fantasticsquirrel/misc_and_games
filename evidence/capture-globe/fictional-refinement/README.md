# Fictional coastline refinement evidence

The `before` directory was captured from commit
`073c6305681bfe9d3f3e07d50858df6f189dcd9a` before any source edit in this
increment. The unchanged Capture browser runner produced the fitted phone and
tablet map captures. A Playwright evidence pass against that same untouched
export added the `zoom-*` files after pressing Zoom in twice (1.44×).

The `after` directory comes from the extended Capture browser runner and uses
the same 320×640 and 1024×768 viewports. For both `archipelago` and `ringlands`
it records:

- `after-*-full-*`: fitted full gameplay view;
- `after-*-component-*`: fitted actual map component;
- `zoom-*-full-*`: full gameplay view at 1.44×; and
- `zoom-*-component-*`: actual map component at 1.44×.

The runner's historical `after-*` filename prefix means “gameplay map capture,”
including inside the `before` evidence directory. `capture-globe-results.json`
records the two viewport smoke outcomes. Other runner-produced files are kept
so the evidence set remains an honest output of the interaction run.

These are deterministic software-rendered Chromium captures on exact loopback,
not photographs from physical phones or tablets.
