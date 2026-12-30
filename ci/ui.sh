set -euo pipefail
export HOME=/tmp
mkdir /tmp/src
cp -r "${SOURCE_DIR:?}"/. /tmp/src/
cd /tmp/src
chmod -R u+w .
npm ci --ignore-scripts --no-audit --no-fund || npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm install --ignore-scripts --no-audit --no-fund --no-save @sparticuz/chromium@158.0.1 playwright-core@1.66.1
extract() {
  curl -fLsS --retry 2 "https://deb.debian.org/debian/pool/main/$1" -o dep.deb
  echo "$2  dep.deb" | sha256sum -c -
  dpkg-deb -x dep.deb /tmp/deps
}
extract n/nspr/libnspr4_4.35-1_amd64.deb 6cca09767e94e4b5d2888ef31ad797bd3e7cec27fbbe98b49b10d4884746ce77
extract n/nss/libnss3_3.87.1-1+deb12u2_amd64.deb bb4339de2e76be9862225447c6c24b9d759baba5ee861d86dfb558ebf4474d14
extract f/fonts-ipafont/fonts-ipafont-gothic_00303-23_all.deb 5f8e0270654fec6577fffa96015067352440065c0b49bbc8b076745a6b4bf3d3
mkdir /tmp/.fonts
cp /tmp/deps/usr/share/fonts/*/*/*.ttf /tmp/.fonts/
export LD_LIBRARY_PATH=/tmp/deps/usr/lib/x86_64-linux-gnu
node tests/renderer.mjs
