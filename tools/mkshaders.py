#!/usr/bin/env python3
"""Genera shaders.js con los shaders de los plugins FFGL (misma fuente que Resolume).
Uso: python3 tools/mkshaders.py   (desde la carpeta lrel-web)"""
import re, os, json
here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, '..', '..', 'rokvid-ffgl', 'src')
out = {}
for prefix, fname in (('L', 'LrelPlugLiquid.cpp'), ('M', 'LrelPlugMotion.cpp'), ('G', 'LrelPlugGlitch.cpp')):
    text = open(os.path.join(src, fname), encoding='utf-8').read()
    for name, body in re.findall(r'static const char (\w+)\[\] = R"\((.*?)\)";', text, re.S):
        # GLSL 4.10 (Mac) → GLSL ES 3.00 (WebGL2 / iPhone)
        body = body.replace('#version 410 core', '#version 300 es\nprecision highp float;\nprecision highp int;', 1)
        out[prefix + '_' + name] = body
with open(os.path.join(here, '..', 'shaders.js'), 'w', encoding='utf-8') as f:
    f.write('// Generado por tools/mkshaders.py desde rokvid-ffgl/src. No editar a mano.\n')
    f.write('const SHADERS = ' + json.dumps(out, ensure_ascii=False, indent=1) + ';\n')
print('shaders.js:', ', '.join(out))
