#!/bin/sh
# 공방 기본 모델 만들기: sh tools/base-model/build.sh
# 필요: python3, numpy, bpy (pip install bpy==5.3.1)
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT="$HERE/../../games/workshop/public/assets/base/female"
TMP=$(mktemp -d)
python3 -I "$HERE/rig.py" -- "$TMP/rigged.blend"
python3 -I -c "import sys,bpy; sys.argv=['x','--','$TMP/raw']; bpy.ops.wm.open_mainfile(filepath='$TMP/rigged.blend'); exec(open('$HERE/export.py').read())"
python3 -I "$HERE/post.py" "$TMP/raw" "$TMP/post" 3000
python3 -I "$HERE/refine.py" "$TMP/post" "$OUT"
echo "만듦: $OUT.json / $OUT.bin"
