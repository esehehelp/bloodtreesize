# Run the Win64 smoke test on a synthetic volume in a disposable guest.
set -euo pipefail
cd /tmp
wine=/tmp/wine-root
mkdir -p "$wine"
extract() {
  curl -fLsS --retry 3 --retry-all-errors "https://deb.debian.org/debian/pool/main/$1" -o dep.deb
  echo "$2  dep.deb" | sha256sum -c -
  dpkg-deb -x dep.deb "$wine"
}
extract w/wine/libwine_8.0~repack-4_amd64.deb 512b715f32fccf2ebec2b63f23d9d83394d30e27cc5570a8ef92c5d3627ef305
extract w/wine/wine64_8.0~repack-4_amd64.deb 4ff56d97fb84c41dd450775f03ae42208f092e822f9baa742dcde951773ecb42
extract libz/libz-mingw-w64/libz-mingw-w64_1.2.13+dfsg-1_all.deb b9e73ca486bc2aa66da86b5724220d2dd7c8299636b1df74c3414757a2170615
extract libu/libunwind/libunwind8_1.6.2-3_amd64.deb 7b297868682836e4c87be349f17e4a56bc287586e3576503e84a5cb5485ce925
export LD_LIBRARY_PATH="$wine/usr/lib/x86_64-linux-gnu"
mkdir -m 700 /tmp/guest
export TMPDIR=/tmp/guest
export HOME=/tmp/guest WINEPREFIX=/tmp/guest/prefix WINEDLLPATH="$wine/usr/lib/x86_64-linux-gnu/wine" WINEDEBUG=-all LC_ALL=C.UTF-8
export WINESERVER="$wine/usr/lib/wine/wineserver64" WINELOADER="$wine/usr/lib/wine/wine64"
ln -sf wineserver64 "$wine/usr/lib/wine/wineserver"
export WINEDLLPATH="$WINEDLLPATH/x86_64-unix:$WINEDLLPATH/x86_64-windows:$WINEDLLPATH"
cp -f "$wine/usr/x86_64-w64-mingw32/lib/zlib1.dll" "$wine/usr/lib/x86_64-linux-gnu/wine/x86_64-windows/"
# CommandLineToArgvW imports shell32, which needs Wine's zlib even on first boot.
# Keep that test-only dependency outside the directory we package.
mkdir /tmp/bootstrap
cp /tmp/src/dist/canopy.exe "$wine/usr/x86_64-w64-mingw32/lib/zlib1.dll" /tmp/bootstrap/
WINEDEBUG=-all,err+module timeout -k 3 65 "$WINELOADER" /tmp/bootstrap/canopy.exe drives
cp -f "$wine/usr/x86_64-w64-mingw32/lib/zlib1.dll" "$WINEPREFIX/drive_c/windows/system32/"
mkdir -p "$WINEPREFIX/dosdevices" /tmp/drive
ln -s /tmp/drive "$WINEPREFIX/dosdevices/t:"
# Restart with T: present so mount enumeration sees the synthetic volume.
timeout -k 3 30 "$WINESERVER" -w
timeout -k 3 75 node /tmp/src/tests/engine.cjs
timeout -k 3 40 "$WINELOADER" /tmp/src/dist/check-pipe.exe
timeout -k 3 90 node /tmp/src/tests/layout.cjs
if [[ -f "${SOURCE_DIR:?}/tests/compare.cjs" && -f "${SOURCE_DIR:?}/bench/baseline.exe" ]]; then
  cp "${SOURCE_DIR:?}/bench/baseline.exe" /tmp/baseline.exe
  timeout -k 3 300 node "${SOURCE_DIR:?}/tests/compare.cjs"
fi

timeout -k 3 110 node /tmp/src/tests/cli.cjs
