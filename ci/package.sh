set -euo pipefail
cd /tmp/src
out="${ARTIFACT_DIR:?}/BloodTreeSize"
mkdir -p "$out/blood-notices"
cp -r dist/. "$out/"
cp /tmp/blood/{LICENSE,THIRD-PARTY-NOTICES.md,UNICODE-LICENSE.txt} "$out/blood-notices/"
cp README.md GUIDE.md CLI.md LICENSE "$out/"
du -sh "$out"

# Self-contained console distribution, no WebView2 or frontend assets.
cli="$ARTIFACT_DIR/Canopy"
mkdir -p "$cli"
cp -r "$out/canopy.exe" "$out/blood-notices" CLI.md LICENSE "$cli/"
du -sh "$cli"
