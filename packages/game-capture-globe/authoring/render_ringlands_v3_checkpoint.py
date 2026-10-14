#!/usr/bin/env python3
"""Render a lightweight, dependency-minimal Ringlands v3 design checkpoint."""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import generate_ringlands_v3 as generator


REGION_SHORT = {"veyra": "V", "issara": "I", "oruna": "O", "keth": "K"}


def path_data(polygons: list[list[list[list[float]]]]) -> str:
    commands: list[str] = []
    for polygon in polygons:
        for ring in polygon:
            commands.append("M " + " L ".join(f"{x:g},{y:g}" for x, y in ring) + " Z")
    return " ".join(commands)


def render_svg() -> str:
    rendered, audit = generator.build()
    match = re.search(r"const RAW_RINGLANDS_V3_TERRITORIES=`(.*)`;", rendered)
    if match is None:
        raise ValueError("generated territory payload is missing")
    territories = json.loads(match.group(1))
    layout = json.loads(generator.LAYOUT.read_text(encoding="utf-8"))
    region_by_id = {region["id"]: region for region in layout["regions"]}
    route_lines = []
    for left, right in layout["seaRoutes"]:
        x1, y1 = territories[left]["center"]
        x2, y2 = territories[right]["center"]
        route_lines.append(
            f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" '
            'stroke="#f2c45e" stroke-width="2" stroke-dasharray="7 6" opacity=".9"/>'
        )

    territory_shapes = []
    territory_labels = []
    for territory_id, territory in territories.items():
        color = region_by_id[territory["regionId"]]["color"]
        territory_shapes.append(
            f'<path d="{path_data(territory["polygons"])}" fill="{color}" fill-rule="evenodd" '
            'stroke="#f6edcb" stroke-width="1.35" stroke-linejoin="round"/>'
        )
        x, y = territory["center"]
        number = territory_id.rsplit("-", 1)[1]
        short = REGION_SHORT[territory["regionId"]] + number
        territory_labels.append(
            f'<circle cx="{x}" cy="{y}" r="9" fill="#f8f1d5" stroke="#18383a" stroke-width="1"/>'
            f'<text x="{x}" y="{y + 3.2:g}" text-anchor="middle" font-size="8.5" '
            f'font-weight="700" fill="#173638">{short}</text>'
        )

    legend = []
    placements = {"veyra": (1040, 112), "issara": (1040, 520), "oruna": (1320, 112), "keth": (1320, 390)}
    for region in layout["regions"]:
        x, y = placements[region["id"]]
        legend.append(
            f'<rect x="{x}" y="{y - 18}" width="14" height="14" rx="3" fill="{region["color"]}"/>'
            f'<text x="{x + 22}" y="{y - 6}" font-size="16" font-weight="700" fill="#f8f1d5">'
            f'{html.escape(region["name"])} (+{region["bonus"]})</text>'
        )
        for index, territory in enumerate(region["territories"]):
            short = REGION_SHORT[region["id"]] + territory["id"].rsplit("-", 1)[1]
            legend.append(
                f'<text x="{x}" y="{y + 13 + index * 18}" font-size="12.5" font-weight="700" '
                f'fill="#f8f1d5">{short}</text>'
                f'<text x="{x + 32}" y="{y + 13 + index * 18}" font-size="12.5" '
                f'fill="#dce8df">{html.escape(territory["name"])}</text>'
            )

    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800" viewBox="0 0 1600 800">
<rect width="1600" height="800" fill="#0d292c"/>
<text x="24" y="35" font-family="sans-serif" font-size="23" font-weight="700" fill="#f8f1d5">Ringlands v3 naturalization — geometry checkpoint</text>
<text x="24" y="59" font-family="sans-serif" font-size="13" fill="#a9c1b9">48 territories · {audit["landEdges"]} frozen land edges · {audit["seaRoutes"]} frozen sea routes · labels correspond to the legend</text>
<g transform="translate(20 82) scale(.98)" font-family="sans-serif">
  <rect x="0" y="0" width="1000" height="620" rx="10" fill="#102f32" stroke="#41615d" stroke-width="2"/>
  <g opacity=".13" stroke="#9bb2aa" stroke-width="1">
    <path d="M200 0V620 M400 0V620 M600 0V620 M800 0V620 M0 155H1000 M0 310H1000 M0 465H1000"/>
  </g>
  {''.join(territory_shapes)}
  {''.join(route_lines)}
  {''.join(territory_labels)}
</g>
<g font-family="sans-serif">{''.join(legend)}</g>
</svg>'''


def write_png(svg: str, output: Path) -> str:
    output.parent.mkdir(parents=True, exist_ok=True)
    try:
        import cairosvg

        cairosvg.svg2png(bytestring=svg.encode("utf-8"), write_to=str(output), output_width=1600, output_height=800)
        return "CairoSVG"
    except ModuleNotFoundError:
        pass

    convert = shutil.which("convert")
    if convert is None:
        raise RuntimeError("checkpoint rendering needs CairoSVG or ImageMagick convert")
    with tempfile.TemporaryDirectory(prefix="ringlands-v3-checkpoint-") as temporary:
        svg_path = Path(temporary) / "checkpoint.svg"
        svg_path.write_text(svg, encoding="utf-8")
        subprocess.run([convert, "-background", "none", str(svg_path), str(output)], check=True)
    return "ImageMagick"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    arguments = parser.parse_args()
    renderer = write_png(render_svg(), arguments.output)
    print(f"wrote {arguments.output} with {renderer}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
