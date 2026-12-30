set -euo pipefail
mkdir -p dist /tmp/wv2
curl -fLsS --retry 3 --retry-all-errors https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg -o /tmp/webview.zip
echo 'ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74  /tmp/webview.zip' | sha256sum -c -
python3 -m zipfile -e /tmp/webview.zip /tmp/wv2
wv=/tmp/wv2/build/native
cp "$wv/x64/WebView2Loader.dll" dist/
cp /tmp/wv2/LICENSE.txt dist/WebView2-LICENSE.txt
printf '#include <eventtoken.h>\n' > "$wv/include/EventToken.h"
x86_64-w64-mingw32-clang++ -O2 -std=c++17 -DUNICODE -D_UNICODE -D_WIN32_WINNT=0x0A00 -static -municode -mwindows \
  -I"$wv/include" native/*.cpp "$wv/x64/WebView2Loader.dll.lib" -o dist/BloodTreeSize.exe -lole32 -lshell32 -luuid -luser32 -lgdi32
objdump -p dist/BloodTreeSize.exe | grep 'DLL Name:'
