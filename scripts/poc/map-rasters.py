"""Bake the paper map at overview scale and its woodland background for close views."""
import base64
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.sax.saxutils import quoteattr
from zipfile import ZipFile

source, client = map(Path, sys.argv[1:])
level = 3
with ZipFile(source / 'forest.pyramid.zip') as archive:
    metadata = dict(line.split('=', 1) for line in archive.read('pyramid.txt').decode().splitlines())
    if metadata.get('VERSION') != '1' or metadata.get('bounds') != '0 0 19800 15900' or metadata.get('imageSize') != '19800 15900':
        raise ValueError('Check the new forest bounds and resolution against the ground map')
    width, height = map(int, metadata['imageSize'].split())
    tiles = []
    for name in sorted(archive.namelist()):
        tile = re.fullmatch(rf'{level}/tile(\d+)x(\d+)\.png', name)
        if tile:
            span = 256 * 2**level
            x, y = (int(value) * span for value in tile.groups())
            image = base64.b64encode(archive.read(name)).decode('ascii')
            tiles.append(f'<image x="{x}" y="{y}" width="{span}" height="{span}" xlink:href="data:image/png;base64,{image}"/>')
    if not tiles:
        raise ValueError('Missing overview forest tiles')

colors = (client / 'src/map-colors.css').read_text()
woodland = ('<defs><mask id="trees">' + ''.join(tiles) + '</mask></defs>'
            f'<rect width="{width}" height="{height}" class="map-paper"/>'
            f'<rect width="{width}" height="{height}" class="map-woodland" mask="url(#trees)"/>')
geometry = json.loads((client / 'knox-country.json').read_text())
terrain = []
for cell in geometry['cells']:
    size = geometry['cellSize']
    if not (0 <= cell['x'] <= width - size and 0 <= cell['y'] <= height - size):
        raise ValueError('Vector geometry extends beyond the overview bounds')
    terrain.append(f'<g transform="translate({cell["x"]} {cell["y"]})" fill-rule="evenodd">')
    for layer in ('water', 'highway', 'railway', 'building'):
        terrain.append(f'<g class="map-{layer}">')
        for path in cell[layer]:
            if isinstance(path, str):
                terrain.append(f'<path d={quoteattr(path)}/>')
            else:
                outline, kind = path
                terrain.append(f'<path d={quoteattr(outline)} data-kind={quoteattr(kind)}/>')
        terrain.append('</g>')
    terrain.append('</g>')

# Rasterize directly at the delivery resolution to bound both file size and decoded memory.
with tempfile.TemporaryDirectory() as work:
    svg = Path(work) / 'map.svg'
    for name, pixels, polygons in [('forest', (2475, 1988), ''), ('overview', (3300, 2650), ''.join(terrain))]:
        svg.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
                       f'width="{pixels[0]}" height="{pixels[1]}" viewBox="0 0 {width} {height}" preserveAspectRatio="none">'
                       f'<style>{colors}</style>{woodland}{polygons}</svg>')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(svg), '-frames:v', '1',
                        '-c:v', 'libwebp', '-quality', '84', '-compression_level', '6', '-pix_fmt', 'yuv420p',
                        str(client / f'knox-{name}.webp')], check=True)
