#include <algorithm>
#include <windows.h>
#include <shlobj.h>
#include <ole2.h>
#include <wrl/client.h>
#include <WebView2.h>
#include <string>
#include <memory>
#include "engine.h"
#include "menu.h"

using Microsoft::WRL::ComPtr;
namespace {
constexpr wchar_t home[] = L"https://app.bloodtreesize.invalid/index.html";
constexpr UINT_PTR driveTimer = 1;
HWND window;
std::wstring dir, token;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> view;
Engine drives, scanner;
unsigned long long serial = 0, scanId = 0, drivesId = 0;
wchar_t volume = 0;
bool menuBusy = false;

// The SDK supplies COM interfaces but not the WRL callback helper on MinGW.
template<class I, const IID& iid, class A, class B>
class Handler final : public I {
    LONG refs = 1;
    HRESULT (*fn)(A,B);
public:
    explicit Handler(HRESULT (*f)(A,B)): fn(f) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (id != IID_IUnknown && id != iid) return E_NOINTERFACE;
        *out = static_cast<I*>(this);
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override {return InterlockedIncrement(&refs);}
    ULONG STDMETHODCALLTYPE Release() override {
        const LONG left = InterlockedDecrement(&refs);
        if (!left) delete this;
        return left;
    }
    HRESULT STDMETHODCALLTYPE Invoke(A a,B b) override {return fn(a,b);}
};
template<class I, const IID& iid, class A, class B>
ComPtr<I> handler(HRESULT (*fn)(A,B)) {
    ComPtr<I> h;
    h.Attach(new Handler<I,iid,A,B>(fn));
    return h;
}
#define CALLBACK_FOR(I,fn) handler<I,IID_##I>(fn).Get()

HRESULT fail(const wchar_t* why) {
    MessageBoxW(window,why,L"BloodTreeSize",MB_ICONERROR|MB_OK);
    PostMessageW(window,WM_CLOSE,0,0);
    return E_FAIL;
}
void post(const std::wstring& prefix,const std::wstring& data) {
    if (view) view->PostWebMessageAsString((prefix+L":"+data).c_str());
}
void stop() {
    scanId = 0;
    scanner.stop();
    cancelShellMenu();
}
void failed() {
    stop();
    post(token,L"{\"event\":\"failure\",\"message\":\"走査エンジンとの接続が切れました。\"}");
}
void endDrives(const std::wstring& data) {
    KillTimer(window,driveTimer);
    drivesId = 0;
    drives.stop();
    post(L"0",data);
}

void command(const std::wstring& msg) {
    if (msg == L"drives") {
        if (drivesId) return;
        drivesId = ++serial;
        if (!drives.start(window,dir+L"canopy.exe",0,drivesId)) endDrives(L"null");
        else SetTimer(window,driveTimer,30000,nullptr);
    } else if (msg == L"stop") {
        stop();
    } else if (msg.rfind(L"scan ",0)==0 || msg.rfind(L"bulk ",0)==0) {
        // scan|bulk <drive> <session> [parallelism]. Parse digits, never forward raw arguments.
        if (msg.size()<8 || msg.size()>26 || msg[5]<L'A' || msg[5]>L'Z' || msg[6]!=L' ') return;
        const auto sep = msg.find(L' ',7);
        const auto session = msg.substr(7,sep==std::wstring::npos ? sep : sep-7);
        if (session.empty() || session.find_first_not_of(L"0123456789")!=std::wstring::npos) return;
        unsigned parallel = 0;
        if (sep!=std::wstring::npos) {
            const auto value = msg.substr(sep+1);
            if (value.empty() || value.size()>2 || value.find_first_not_of(L"0123456789")!=std::wstring::npos) return;
            for (auto c : value) parallel = parallel*10 + (c-L'0');
            if (parallel>64) return;
        }
        stop();
        volume = msg[5];
        token = session;
        scanId = ++serial;
        if (!scanner.start(window,dir+L"canopy.exe",volume,scanId,parallel,msg[0]==L'b')) failed();
    } else if (scanId && !scanner.send(msg)) failed();
}

void receive(const Packet& packet) {
    if (packet.session == drivesId) {endDrives(packet.closed ? L"null" : packet.line); return;}
    if (packet.session != scanId) return;
    if (packet.closed) {failed(); return;}
    const auto& line = packet.line;
    if (line.empty() || line[0]!=L'!') {post(token,line); return;}
    // Shell requests are resolved by Blood from sorted directory ID + row.
    // No WebView message is interpreted as a file name.
    if (line.size()<6 || line[2]!=volume || line[3]!=L':' || line[4]!=L'\\' ||
        (line[1]!=L'm' && line[1]!=L'x' && line[1]!=L'r')) {
        post(token,L"{\"event\":\"notice\",\"message\":\"この項目をシェルで開けません。\"}");
        return;
    }
    if (menuBusy) return;
    menuBusy = true;
    const int code = shellAction(window,line.c_str()+2,line[1]);
    menuBusy = false;
    if (controller && GetForegroundWindow()==window) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    if (packet.session != scanId || !code) return;
    post(token,code==10 ? L"{\"event\":\"notice\",\"message\":\"変更を反映するには再走査してください。\"}" :
                          L"{\"event\":\"notice\",\"message\":\"シェル操作に失敗しました。\"}");
}
HRESULT onMessage(ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs* args) {
    LPWSTR source = nullptr, text = nullptr;
    if (SUCCEEDED(args->get_Source(&source)) && source && wcscmp(source,home)==0 &&
        SUCCEEDED(args->TryGetWebMessageAsString(&text)) && text) command(text);
    CoTaskMemFree(text);
    CoTaskMemFree(source);
    return S_OK;
}
HRESULT onNavigation(ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* args) {
    LPWSTR uri = nullptr;
    if (FAILED(args->get_Uri(&uri)) || !uri || wcscmp(uri,home)!=0) args->put_Cancel(TRUE);
    else {stop(); drives.stop(); drivesId=0; KillTimer(window,driveTimer);}
    CoTaskMemFree(uri);
    return S_OK;
}
HRESULT onNewWindow(ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* args) {
    return args->put_Handled(TRUE);
}
void resize() {
    if (!controller) return;
    RECT bounds{};
    GetClientRect(window,&bounds);
    controller->put_Bounds(bounds);
}
HRESULT onController(HRESULT hr,ICoreWebView2Controller* value) {
    if (FAILED(hr) || !value) return fail(L"WebView2 を起動できません。ランタイムを確認してください。");
    controller = value;
    if (FAILED(controller->get_CoreWebView2(&view))) return fail(L"WebView2 を取得できません。");
    ComPtr<ICoreWebView2Settings> settings;
    if (SUCCEEDED(view->get_Settings(&settings))) {
        settings->put_AreDefaultContextMenusEnabled(FALSE);
        settings->put_AreDevToolsEnabled(FALSE);
        settings->put_AreHostObjectsAllowed(FALSE);
        settings->put_IsStatusBarEnabled(FALSE);
        settings->put_IsWebMessageEnabled(TRUE);
    }
    ComPtr<ICoreWebView2_3> v3;
    if (FAILED(view->QueryInterface(IID_ICoreWebView2_3, reinterpret_cast<void**>(v3.GetAddressOf()))) ||
        FAILED(v3->SetVirtualHostNameToFolderMapping(L"app.bloodtreesize.invalid",(dir+L"ui").c_str(),COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY)))
        return fail(L"WebView2 を更新してください。");
    EventRegistrationToken t{};
    if (FAILED(view->add_NavigationStarting(CALLBACK_FOR(ICoreWebView2NavigationStartingEventHandler,onNavigation),&t)) ||
        FAILED(view->add_NewWindowRequested(CALLBACK_FOR(ICoreWebView2NewWindowRequestedEventHandler,onNewWindow),&t)) ||
        FAILED(view->add_WebMessageReceived(CALLBACK_FOR(ICoreWebView2WebMessageReceivedEventHandler,onMessage),&t)))
        return fail(L"画面を初期化できません。");
    resize();
    controller->put_IsVisible(TRUE);
    return view->Navigate(home);
}
HRESULT onEnvironment(HRESULT hr,ICoreWebView2Environment* environment) {
    if (FAILED(hr) || !environment || FAILED(environment->CreateCoreWebView2Controller(window,
        CALLBACK_FOR(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,onController))))
        return fail(L"Microsoft Edge WebView2 Runtime を確認してください。");
    return S_OK;
}

LRESULT CALLBACK wndProc(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
    LRESULT result = 0;
    if (forwardShellMessage(msg,w,l,result)) return result;
    switch (msg) {
    case WM_ENGINE: {
        Packet packet{};
        if (drives.take(packet) || scanner.take(packet)) receive(packet);
        return 0;
    }
    case WM_TIMER: if (w==driveTimer && drivesId) endDrives(L"null"); return 0;
    case WM_GETMINMAXINFO: {
        auto info = reinterpret_cast<MINMAXINFO*>(l);
        const auto dpi = GetDpiForWindow(hwnd);
        info->ptMinTrackSize = {MulDiv(920,dpi,96),MulDiv(560,dpi,96)};
        return 0;
    }
    case WM_SIZE: resize(); return 0;
    case WM_MOVE: if (controller) controller->NotifyParentWindowPositionChanged(); break;
    case WM_SETFOCUS:
        if (!menuBusy && controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        break;
    case WM_DPICHANGED: {
        const auto r = reinterpret_cast<RECT*>(l);
        SetWindowPos(hwnd,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOACTIVATE|SWP_NOZORDER);
        return 0;
    }
    case WM_DESTROY:
        stop(); drives.stop();
        if (controller) controller->Close();
        view.Reset(); controller.Reset();
        PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(hwnd,msg,w,l);
}
}

int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int show) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if (FAILED(OleInitialize(nullptr))) return 1;
    wchar_t path[32768]{};
    if (!GetModuleFileNameW(nullptr,path,32768)) return 1;
    dir = path;
    dir.resize(dir.find_last_of(L'\\')+1);
    WNDCLASSW wc{};
    wc.hInstance = instance;
    wc.lpfnWndProc = wndProc;
    wc.hCursor = LoadCursorW(nullptr,IDC_ARROW);
    wc.lpszClassName = L"BloodTreeSize.WebView";
    wc.hbrBackground = CreateSolidBrush(RGB(29,32,37));
    RegisterClassW(&wc);
    const auto dpi = GetDpiForSystem();
    RECT work{};
    SystemParametersInfoW(SPI_GETWORKAREA,0,&work,0);
    const int width = std::min(MulDiv(1380,dpi,96),static_cast<int>(work.right-work.left));
    const int height = std::min(MulDiv(900,dpi,96),static_cast<int>(work.bottom-work.top));
    window = CreateWindowW(wc.lpszClassName,L"BloodTreeSize",WS_OVERLAPPEDWINDOW,
        work.left+(work.right-work.left-width)/2,work.top+(work.bottom-work.top-height)/2,width,height,
        nullptr,nullptr,instance,nullptr);
    if (!window) return 1;
    ShowWindow(window,show);
    PWSTR local = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local))) return 1;
    const std::wstring profile = std::wstring(local)+L"\\BloodTreeSize.WebView2";
    CoTaskMemFree(local);
    const auto hr = CreateCoreWebView2EnvironmentWithOptions(nullptr,profile.c_str(),nullptr,
        CALLBACK_FOR(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,onEnvironment));
    if (FAILED(hr)) fail(L"Microsoft Edge WebView2 Runtime が必要です。");
    MSG msg{};
    while (GetMessageW(&msg,nullptr,0,0)>0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
    OleUninitialize();
    return 0;
}
