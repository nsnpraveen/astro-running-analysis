#!/usr/bin/env python3
"""Set a new app version: updates version.json and every ?v= in index.html,
so browsers and the GitHub Pages cache always fetch the new files."""
import re, datetime, json, pathlib
root = pathlib.Path(__file__).parent
v = datetime.datetime.now().strftime('%Y%m%d.%H%M')
p = root / 'index.html'
s = p.read_text()
s = re.sub(r'\?v=[0-9.]+', f'?v={v}', s)
s = re.sub(r"const APP_VERSION = '[^']*'", f"const APP_VERSION = '{v}'", s)
p.write_text(s)
(root / 'version.json').write_text(json.dumps({'version': v}) + '\n')
print(v)
