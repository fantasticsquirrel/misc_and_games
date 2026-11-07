# Battleship implementation evidence

Status: in progress, not release-qualified.

## Baseline

- 2026-11-08: fetched origin, live main bb7f437f921137bae51f122ee5853162efb706e2.
- Single feature branch: feature/battleship-integration. Main unchanged; untracked .hermes/ preserved.
- Scope: Classic + Quick Fleet, local/computer/pass-and-play and both LAN hosts.
- Plans remain until full scoped verification; physical-device, signing and deployment proof are separate gates. No production changes authorized.

## Milestones

- [x] Import authorized implementation plan and 34-item Capture UI checklist.
- [ ] Baseline regressions and shared UI screenshots.
- [ ] Pure rules/private projections/AI.
- [ ] Local game, saves, privacy and accessible UI.
- [ ] Both server hosts, client dispatch and multi-actor bots.
- [ ] Durable pending recovery and lifecycle.
- [ ] Integration, full regressions, OWASP and screenshot matrix.
- [ ] Physical-device qualification; signing/deployment gates explicitly recorded.

## Capture UI acceptance

All CUI-01–34 initially NOT RUN. Conditional zoom/decorative checks only apply if those features ship. Record per-ID command, SHA, environment and artifact here.
