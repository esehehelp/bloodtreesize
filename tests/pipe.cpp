// The same CreateProcess/pipe/message loop used by the WebView host. No
// browser or shell extension is needed to exercise this part on Wine.
#include "engine.h"
#include <cstdio>

int wmain() {
    wchar_t filename[32768]{};
    if (!GetModuleFileNameW(nullptr,filename,32768)) return 1;
    std::wstring exe(filename);
    exe.resize(exe.find_last_of(L'\\')+1);
    exe += L"canopy.exe";
    HWND window = CreateWindowW(L"STATIC",L"pipe test",0,0,0,0,0,HWND_MESSAGE,nullptr,nullptr,nullptr);
    if (!window) return 2;
    Engine engine;
    if (!engine.start(window,exe,L'T',1,1)) return 3;
    if (engine.send(L"C:\\untrusted") || engine.send(L"0 0\n1 0")) return 4;
    if (engine.send(L"q 0 1 2 3 4 0 X") || engine.send(L"h 1 0\ns 1 0 0 0")) return 11;
    if (!engine.send(L"w 0 1 2 3")) return 5;
    bool preview = false, ready = false;
    MSG msg{};
    while (GetMessageW(&msg,nullptr,0,0)>0) {
        if (msg.message != WM_ENGINE) {
            DispatchMessageW(&msg);
            continue;
        }
        Packet p{};
        if (!engine.take(p) || p.closed || p.session!=1) return 6;
        if (p.line.find(L"\"event\":\"progress\"") != std::wstring::npos) preview=true;
        if (p.line.find(L"\"event\":\"ready\"") != std::wstring::npos) {
            if (p.line.find(L"\"parallel\":1,")==std::wstring::npos &&
                p.line.find(L"\"parallel\":1}")==std::wstring::npos) return 10;
            ready=true;
            if (!engine.send(L"q 1 1 1 0 0 0 20808")) return 12;
        }
        if (p.line.find(L"\"event\":\"search\"") != std::wstring::npos) {
            if (p.line.find(L"先頭.txt")==std::wstring::npos) return 13;
            if (!engine.send(L"0 0 1")) return 7;
        }
        if (p.line.find(L"\"event\":\"page\"") != std::wstring::npos) {
            if (!ready || !preview || p.line.find(L"日本語") == std::wstring::npos) return 8;
            engine.stop();
            DestroyWindow(window);
            puts("Native Win64 host pipe and UTF-16 message delivery passed");
            return 0;
        }
    }
    return 9;
}
