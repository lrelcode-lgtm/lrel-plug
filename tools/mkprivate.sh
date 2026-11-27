#!/bin/bash
# Cifra los shaders de Lrel.plug (efectos que recrean RokVid) para el link privado.
# Solo se abren con la clave de ../privado/clave.txt (fuera del repositorio, nunca se sube a GitHub).
# Uso (desde lrel-web): ./tools/mkprivate.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
PRIV="$HERE/../privado"
mkdir -p "$PRIV"
[ -s "$PRIV/clave.txt" ] || openssl rand -base64 24 | tr '+/' '-_' | tr -d '=\n' > "$PRIV/clave.txt"
KEY="$(cat "$PRIV/clave.txt")"
TMP="$(mktemp)"
python3 - "$HERE/../rokvid-ffgl/src/LrelPlug.cpp" "$TMP" <<'PY'
import re, sys, json
text = open(sys.argv[1], encoding='utf-8').read()
out = {}
for name, body in re.findall(r'static const char (\w+)\[\] = R"\((.*?)\)";', text, re.S):
    out['P_' + name] = body.replace('#version 410 core', '#version 300 es\nprecision highp float;\nprecision highp int;', 1)
open(sys.argv[2], 'w', encoding='utf-8').write(json.dumps(out))
print('cifrados:', ', '.join(out))
PY
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -md sha256 -salt -pass "pass:$KEY" -in "$TMP" -out "$HERE/p.enc"
rm -f "$TMP"
echo "https://lrelcode-lgtm.github.io/lrel-plug/#k=$KEY" > "$PRIV/LINK-PRIVADO.txt"
echo "listo: p.enc · link privado en privado/LINK-PRIVADO.txt"
