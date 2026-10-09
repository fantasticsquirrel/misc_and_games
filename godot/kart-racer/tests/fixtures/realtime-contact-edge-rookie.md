# Realtime contact road-edge fixture

`realtime-contact-edge-rookie.bin` contains four raw shared-physics kart endpoints,
credited progress and chassis families, captured before contact correction.

- Fixture SHA-256: `42eec315c1f89eff95e7f728a9296e9a8afe7ea6e3471b86f5686895b074a4e8`.
- Origin: first moving-player ROOKIE failure at tick 2528 in the promotion-v1
  full-race audit; source witness SHA-256
  `544e8a721879bc359569c066cfb0f7c90231b0b36e233f7dd317de263fd80a68`.
- Capture engine: `4.7.2.stable.official.ed1daf0bf`.
- Capture driver SHA-256:
  `e419bae4356e6a258321d85ff6e88372629b3e3e5fbc8ad6cd0f67f5957149e6`.
- Raw dune body margin: `0.114309933146882 m`; the old contact-only result:
  `0.0641688106901803 m`, below the unchanged `>0.10 m` full-race requirement.

The test hashes the exact bytes it decodes, then invokes the live contact resolver
without rerunning AI or the race. It checks both entrant orders and explicitly
labeled equally translated reserve cases. The independent original road oracle
samples 32 perimeter points per body; this is empirical endpoint evidence, not a
continuous road or swept-body certificate. All-pair separation, cumulative
correction limits and unchanged credited progress remain required.
