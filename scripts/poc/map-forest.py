"""Export the game's overview forest tiles in absolute Knox Country coordinates."""
import base64
import re
import sys
from pathlib import Path
from zipfile import ZipFile

source, destination = map(Path, sys.argv[1:])
level = 3  # One pixel covers eight game squares at this pyramid level.
with ZipFile(source / 'forest.pyramid.zip') as archive:
    metadata = dict(line.split('=', 1) for line in archive.read('pyramid.txt').decode().splitlines())
    if metadata.get('VERSION') != '1' or metadata.get('bounds') != '0 0 19800 15900' or metadata.get('imageSize') != '19800 15900':
        raise ValueError('Check the new forest bounds and resolution against the ground map')
    width, height = map(int, metadata['imageSize'].split())
    tiles = []
    for name in sorted(archive.namelist()):
        tile = re.fullmatch(rf'{level}/tile(\d+)x(\d+)\.png', name)
        if tile:
            x, y = (int(value) * 256 for value in tile.groups())
            image = base64.b64encode(archive.read(name)).decode('ascii')
            tiles.append(f'<image x="{x}" y="{y}" width="256" height="256" href="data:image/png;base64,{image}"/>')
    if not tiles:
        raise ValueError('Missing overview forest tiles')

# Preserve the padded edge tiles at their native scale and crop to the game bounds.
destination.write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
    f'viewBox="0 0 {width / 2**level} {height / 2**level}">'
    '<defs><mask id="trees">' + ''.join(tiles) + '</mask></defs>'
    '<rect width="100%" height="100%" fill="#bdc5a3" mask="url(#trees)"/></svg>\n'
)
