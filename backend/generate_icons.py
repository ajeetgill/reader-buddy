#!/usr/bin/env python3
import os
from cairosvg import svg2png

svg_path = "../extension/images/icon.svg"
output_dir = "../extension/images/"

sizes = [16, 48, 128]

if not os.path.exists(svg_path):
    print(f"SVG file not found: {svg_path}")
    exit(1)

with open(svg_path, "r") as f:
    svg_content = f.read()

for size in sizes:
    output_path = os.path.join(output_dir, f"icon{size}.png")
    svg2png(bytestring=svg_content, write_to=output_path, 
            output_width=size, output_height=size)
    print(f"Generated {output_path}")

print("All icons generated successfully!")