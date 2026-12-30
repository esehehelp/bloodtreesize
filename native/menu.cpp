#include "menu.h"
#include <shellapi.h>
#include <shlobj.h>
#include <ole2.h>
#include <wrl/client.h>

using Microsoft::WRL::ComPtr;
static ComPtr<IContextMenu2> menu2;
static ComPtr<IContextMenu3> menu3;
static bool tracking = false;

void cancelShellMenu() {
    if (tracking) EndMenu();
}

bool forwardShellMessage(UINT msg, WPARAM w, LPARAM l, LRESULT& result) {
    if (!tracking) return false;
    switch (msg) {
    case WM_ACTIVATEAPP:
    case WM_ACTIVATE:
        if (LOWORD(w) == 0) cancelShellMenu();
        break;
    case WM_CANCELMODE:
        cancelShellMenu();
        break;
    case WM_INITMENUPOPUP:
    case WM_DRAWITEM:
    case WM_MEASUREITEM:
    case WM_MENUCHAR:
        if (menu3) return menu3->HandleMenuMsg2(msg, w, l, &result) == S_OK;
        if (menu2) return menu2->HandleMenuMsg(msg, w, l) == S_OK;
        break;
    }
    return false;
}

// Run on the actual foreground owner's STA, after the WebView callback has
// returned. A hidden window in a different process cannot reliably own capture.
static int popup(HWND hwnd, PCIDLIST_ABSOLUTE pidl, bool extended) {
    POINT pt{};
    GetCursorPos(&pt);
    ComPtr<IShellFolder> parent;
    PCUITEMID_CHILD child = nullptr;
    if (FAILED(SHBindToParent(pidl, IID_PPV_ARGS(&parent), &child))) return 3;
    ComPtr<IContextMenu> context;
    if (FAILED(parent->GetUIObjectOf(hwnd, 1, &child, IID_IContextMenu, nullptr,
                                     reinterpret_cast<void**>(context.GetAddressOf())))) return 4;
    HMENU menu = CreatePopupMenu();
    if (!menu) return 5;
    const UINT flags = CMF_NORMAL | (extended ? CMF_EXTENDEDVERBS : 0);
    if (FAILED(context->QueryContextMenu(menu, 0, 1, 0x7fff, flags))) {
        DestroyMenu(menu);
        return 6;
    }
    if (FAILED(context.As(&menu3))) context.As(&menu2);
    UINT choice = 0;
    if (GetForegroundWindow() == hwnd) {
        ReleaseCapture();
        SetFocus(hwnd);
        tracking = true;
        choice = TrackPopupMenuEx(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON,
                                  pt.x, pt.y, hwnd, nullptr);
        tracking = false;
        PostMessageW(hwnd, WM_NULL, 0, 0);
    }
    DestroyMenu(menu);
    menu3.Reset();
    menu2.Reset();
    if (!choice) return 0;
    CMINVOKECOMMANDINFOEX invoke{};
    invoke.cbSize = sizeof(invoke);
    invoke.fMask = CMIC_MASK_UNICODE | CMIC_MASK_PTINVOKE | CMIC_MASK_NOASYNC;
    invoke.hwnd = hwnd;
    invoke.lpVerb = MAKEINTRESOURCEA(choice - 1);
    invoke.lpVerbW = MAKEINTRESOURCEW(choice - 1);
    invoke.nShow = SW_SHOWNORMAL;
    invoke.ptInvoke = pt;
    HRESULT hr = context->InvokeCommand(reinterpret_cast<CMINVOKECOMMANDINFO*>(&invoke));
    if (hr == HRESULT_FROM_WIN32(ERROR_CANCELLED)) return 0;
    return FAILED(hr) ? 7 : 10;
}

int shellAction(HWND owner, const wchar_t* path, wchar_t action) {
    PIDLIST_ABSOLUTE pidl = nullptr;
    if (FAILED(SHParseDisplayName(path, nullptr, &pidl, 0, nullptr))) return 2;
    const int code = action == L'r' ? (FAILED(SHOpenFolderAndSelectItems(pidl, 0, nullptr, 0)) ? 8 : 0)
                                    : popup(owner, pidl, action == L'x');
    CoTaskMemFree(pidl);
    return code;
}
