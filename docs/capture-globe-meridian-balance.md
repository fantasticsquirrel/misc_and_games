# Meridian Reach: longer paired comparative evidence

Verified 2026-10-15 against `34c91f5`, without changing rules, geometry,
bonuses or AI. This supersedes the 1,000-action/one-seed run for comparative
pacing, not for its different historical fixtures. [Raw games and reproduction](../evidence/capture-globe/meridian-reach-v1/paired-12000/README.md).

## Design and completion

1,290 games, 645 per map, at 12,000 actions. Each map has 525 mixed-seat games:
three independently selected setup seeds per 2–8-seat case, every opener,
all five cyclic level assignments. Another 120 strength games per map pair
each level comparison across three seeds, both assignments and both openers.
All 645 cross-map fixture tuples match numeric seed, seats, levels and opener;
the original harness's map-dependent seed offsets were deliberately removed.
Map-specific territory order/layout remains unchanged, so this is matched
randomization, not identical geographic starting positions.

| Map | All completed | Mixed completed | Strength completed | Censored |
| --- | ---: | ---: | ---: | ---: |
| Atlas Front (`globe`) | 613/645 (95.04%) | 493/525 | 120/120 | 32 |
| Meridian Reach | 624/645 (96.74%) | 505/525 | 119/120 | 21 |

Every cap remains right-censored, never a draw. There were zero policy-stopped
games; all runs respected budgets (maximum 64 actions/run). Atlas's 32 censored
games and 20 Meridian games were still changing ownership. One Meridian
seven-seat game had a 6,775-action terminal no-ownership-change window:
seed 11351, opener index 5, levels `[2,3,4,5,1,2,3]`. That is a real sampled
pacing pathology, not erased because the aggregate is favorable. No new-map
rule/geometry defect was established by it; no policy tuning was performed.

## Completion-action distributions

Mixed series only; completed games only, **excluding censored durations**.
Quantiles select sorted index `floor((n-1)*p)`. Full summaries also retain all
observed-action distributions, explicitly marked censored.

| Seats | Atlas completed / total | Meridian completed / total | Atlas p10 / p50 / p90 / p95 | Meridian p10 / p50 / p90 / p95 |
| --- | ---: | ---: | --- | --- |
| 2 | 28/30 | 30/30 | 233 / 342 / 1909 / 2249 | 211 / 379 / 1623 / 1629 |
| 3 | 45/45 | 43/45 | 338 / 723 / 3767 / 5957 | 367 / 936 / 3962 / 7144 |
| 4 | 58/60 | 60/60 | 619 / 1277 / 3847 / 6004 | 535 / 1016 / 4060 / 4739 |
| 5 | 73/75 | 71/75 | 757 / 1920 / 4057 / 5863 | 671 / 1685 / 6055 / 6703 |
| 6 | 82/90 | 84/90 | 1008 / 1912 / 4454 / 5959 | 894 / 1645 / 4108 / 7725 |
| 7 | 93/105 | 101/105 | 899 / 1955 / 4453 / 5630 | 957 / 1650 / 3709 / 4875 |
| 8 | 114/120 | 116/120 | 1146 / 2586 / 5876 / 7676 | 1020 / 1880 / 4517 / 5789 |

Meridian has fewer caps and lower median actions at 4–8 seats in this sample,
not uniformly faster play: two/three-seat medians and three/five/six-seat p95s
are higher. The JSON's per-seat two-seat aggregate additionally includes the
strength series; the table deliberately does not mix them.

## Opener and setup sensitivity

Mixed completed-game first-opener wins: Atlas 114/493 (23.12%), Meridian
105/505 (20.79%). Equal-seat descriptive reference `sum(1/seats)` is
99.30/493 (20.14%) and 101.46/505 (20.09%), respectively. These are not
significance tests or proof of absent opening advantage. If every censored
game eventually lost/won for the opener, all-mixed opener rates range
21.71–27.81% for Atlas and 20.00–23.81% for Meridian.

Across the three mixed seed-sample families, Atlas completed 172,159,162 of
175 and first-opener wins were 41,31,42; Meridian completed 169,168,168 and
first-opener wins were 31,30,44. Each family spans different seat-specific
seeds; those numbers are descriptive, not three interchangeable games.
The JSON records each individual seat-count/seed cluster and absolute winning
seat counts. For example eight-seat Meridian wins by seat 1–8 were
10,12,16,13,21,14,14,16 (Atlas 14,5,20,17,20,16,9,13). Policy level placement,
setup allocation, elimination and censoring confound these counts; opener
rotation does not separately identify a causal geographic setup advantage.

Only three setup clusters per case underpin many correlated opener/placement
repeats. Do not treat game-level Wilson intervals as independent paired
inference, claim universal fairness, or infer monotonic AI strength. No
human-play or installed-device performance conclusion follows.

## Region control observations

All series, post-AI-run sampling (Meridian denominator 67,649 AI runs).
Captures count observed transitions into an active owner's control; breaks
count loss to no single active owner. Direct owner-to-owner transitions can
increment captures without breaks. Short intra-run captures/losses are not
observed. Initial ownership is not a capture. Occupancy and captures are not
independent observations or continuous holding durations.

| Meridian region | Captures | Breaks | Occupied samples | Occupancy | Occupied samples / capture |
| --- | ---: | ---: | ---: | ---: | ---: |
| Norvale | 2628 | 1843 | 21043 | 31.11% | 8.01 |
| Sundervale | 4612 | 3507 | 34460 | 50.94% | 7.47 |
| Vesper | 2635 | 2006 | 11418 | 16.88% | 4.33 |
| Amber | 5946 | 4494 | 28738 | 42.48% | 4.83 |
| Eastmere | 5900 | 3522 | 43753 | 64.68% | 7.42 |
| Tala | 3039 | 2145 | 28843 | 42.64% | 9.49 |
| Koru | 5637 | 3406 | 38175 | 56.43% | 6.77 |

Meridian's small Eastmere/Koru are held more frequently than large Vesper;
this is evidence of unequal acquisition/exposure, not automatic bonus failure.
Atlas occupancy ranges 27.15% Eastreach to 69.69% Southreach; its other regions
are Northreach 38.25%, Isleward 42.82%, Sunlands 48.77%, Westfold 42.26%.
The full distributions and terminal winner ownership remain in raw/summary
artifacts. Winner-held-at-finish is especially uninformative in total conquest,
where the winner naturally owns the active board; it is not evidence of a
region causing victory.

## Structural comparison and source qualification

All SD values are population SD. Both runtime maps have 48 territories.

| Graph | Regions / edges | Degree mean / median / SD | Region size mean / median / SD |
| --- | --- | --- | --- |
| Atlas Front | 6 / 91 | 3.791667 / 4 / 0.978058 | 8 / 7.5 / 1.914854 |
| Meridian | 7 / 80 | 3.333333 / 3 / 0.942809 | 6.857143 / 6 / 2.587253 |
| Classic standard | 6 / 83 (42 territories) | 3.952381 / 4 / 1.214052 | 7 / 6.5 / 2.828427 |

Meridian degree histogram: 2:9, 3:20, 4:14, 5:4, 6:1; Atlas: 2:4,
3:16, 4:15, 5:12, 6:1. Meridian region-size histogram: 4:1, 5:2, 6:1,
7:1, 9:1, 12:1; Atlas: 6:1, 7:2, 8:2, 12:1. Thus Meridian is sparser
and has more varied region sizes, without global bridges/articulations.

The [source-qualified comparative report](research/capture-globe-cartography.md)
recomputed all six datasets and passed nine research tests. Its full means,
medians, population SDs and histograms match checked-in exports; Meridian's
nine authoring tests also pass. The full degree list in the Meridian design
record is in authoring order, not runtime lexicographic territory order.
Classic standard is independently corroborated at 42/83, not the flawed
81-edge transcription or a different wrong 83-edge graph. Godstorm remains
surface-only community evidence; 2210 Earth/Moon are separate typed graphs;
both disputed LOTR graphs remain distinct. These different rulesets supply
structural context, not matched gameplay benchmarks. The chosen 40–52 node,
6–8 region, 3.2–4.3 mean-degree envelope is a design choice, not a claim that
all researched variants fall within it or that conformity proves balance.

This evidence-only increment does not repeat unchanged mobile/server/device
coverage or grant production-release approval. No merge or deployment.
