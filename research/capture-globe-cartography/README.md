# Capture the Globe cartography research package

This directory preserves reviewable factual graph exports, derived statistics,
source qualifications, and the standard-library-only reproducer used for the new
map design. It contains no board images, publisher artwork, reference checkouts,
private caches, or copied repository source files.

## Reproduce

From the repository root:

```sh
python3 research/capture-globe-cartography/analyze_graphs.py --check
python3 -m unittest discover -s research/capture-globe-cartography/tests -v
```

The first command recomputes every statistic in memory from each exported factual
`graph.json`, verifies `nodes.csv` and `edges.csv` describe the same graph, and
compares generated JSON and Markdown byte-for-byte with the checked-in results.
Run without `--check` only when intentionally regenerating derived statistics.
No network access or external checkout is required. If an upstream transcription
must later be re-audited, fetch its immutable URL from the graph metadata into a
temporary directory outside the repository (for example
`/tmp/capture-globe-cartography-sources`) and never vendor the checkout or art.

There are exactly nine research tests. They cover the inventory and scope labels,
commit-pinned provenance, CSV/JSON equivalence, derived-output reproducibility,
the corrected classic graph, qualified Godstorm surface graph, independent 2210
Earth/Moon graphs, both disputed LOTR graphs, and complete distribution/exposure
fields.

## Contents

- `dataset-manifest.json`: concise scope and confidence boundaries.
- `datasets/*/graph.json`: nodes, regions, bonuses, edges, validation, and pinned
  source metadata.
- `datasets/*/{nodes,edges}.csv`: portable factual exports.
- `datasets/*/stats.json`: machine-readable full lists, population distributions,
  topology, exposure, bonus, and path metrics.
- `datasets/*/stats.md`: the same results for human review.
- `classic-standard-crosscheck.json`: exact raw-81 versus standard-83 omissions.
- `source-comparisons.json`: classic source defects and the five genuine LOTR
  disagreements after four spelling aliases.

The data describes named source transcriptions. It does not establish a universal
balance theorem, authenticate disputed publisher boards, or make the variants'
different rules mechanically equivalent.
