set -euo pipefail
cd /tmp/src
out="${ARTIFACT_DIR:?}/BloodTreeSize"
mkdir -p "$out/blood-notices"
cp -r dist/. "$out/"
cp /tmp/blood/{LICENSE,THIRD-PARTY-NOTICES.md,UNICODE-LICENSE.txt} "$out/blood-notices/"
cp README.md GUIDE.md LICENSE "$out/"
du -sh "$out"
