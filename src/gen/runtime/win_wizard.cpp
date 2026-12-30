#include "win_wizard.hpp"

#include <windows.h>

#include <commctrl.h>
#include <shlobj.h>
#include <uxtheme.h>
#include <vssym32.h>

#include <cwchar>

#ifdef FORGE_RTL
#include "i18n.hpp"
#endif
#include "win_theme.hpp"

namespace forge_app {

#ifdef FORGE_RTL
bool rtl_language(const std::wstring& tag) {
  std::string narrow;
  for (const wchar_t c : tag) narrow += c < 128 ? static_cast<char>(c) : '?';  // a tag is ASCII
  return forge_i18n::rtl_tag(narrow);
}
#endif

#ifndef FORGE_SETUP_SCREENS  // the app's own screens take the place of these windows
namespace {

namespace theme = forge::win::theme;

enum class Page { Language, Welcome, Location };
enum Id { kNext = IDOK, kCancel = IDCANCEL, kBack = 100, kOpen, kBrowse, kLanguages, kFolder, kStartMenu, kDesktop, kHeader, kOther };
constexpr UINT kRebuild = WM_APP;
constexpr int kBand = 68;  // the white band at the top

// {} is the app, {new} its version.
struct Texts {
  const wchar_t *language, *choose_language, *ok, *cancel, *back, *next, *install, *just_open;
  const wchar_t *welcome, *welcome_note;
  const wchar_t *location, *location_note, *location_group, *location_label, *browse, *start_menu, *desktop;
};
constexpr Texts kEnglish = {
    L"Choose the language", L"Please choose your language", L"OK", L"Cancel", L"&Back", L"&Next", L"&Install", L"Just &open",
    L"Welcome to the {} setup",
    L"This wizard installs {} on this computer, only for you. It does not need an administrator.\n\nVersion: {new}\n\nClick Next to continue, or Just open to use {} without installing it.",
    L"Choose the install location", L"Where {} is installed and which shortcuts it gets", L"Program location", L"Install {} in:", L"B&rowse...",
    L"Create a &Start menu entry", L"Create a &desktop icon",
};
constexpr Texts kPortuguese = {
    L"Escolha o idioma", L"Por favor, escolha o seu idioma", L"OK", L"Cancelar", L"&Voltar", L"&Avançar", L"&Instalar", L"Só a&brir",
    L"Bem-vindo à instalação do {}",
    L"Este assistente instala o {} neste computador, só para você. Não precisa de administrador.\n\nVersão: {new}\n\nClique em Avançar para continuar, ou em Só abrir para usar o {} sem instalar.",
    L"Escolha o local da instalação", L"Onde o {} fica instalado e quais atalhos ele ganha", L"Local do programa", L"Instalar o {} em:", L"P&rocurar...",
    L"Criar um atalho no menu &Iniciar", L"Criar um ícone na área de &trabalho",
};

// One window whose controls are made again for each page. Positions are in pixels at 96 DPI.
class Window {
 public:
  explicit Window(Wizard& wizard) : wizard_(wizard), page_(wizard.languages.empty() ? Page::Welcome : Page::Language) {}

  Wizard::Answer run() {
    const HINSTANCE instance = GetModuleHandleW(nullptr);
    const INITCOMMONCONTROLSEX controls = {sizeof(controls), ICC_STANDARD_CLASSES};
    InitCommonControlsEx(&controls);
    WNDCLASSEXW type = {};
    type.cbSize = sizeof(type);
    type.lpfnWndProc = procedure;
    type.hInstance = instance;
    type.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
    type.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    type.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_BTNFACE + 1);
    type.lpszClassName = L"forge-setup";
    RegisterClassExW(&type);
    window_ = CreateWindowExW(WS_EX_CONTROLPARENT, type.lpszClassName, wizard_.name.c_str(), kStyle, CW_USEDEFAULT, CW_USEDEFAULT, 0, 0, nullptr, nullptr, instance, this);
    if (!window_) return Wizard::Answer::Cancel;
    dpi_ = GetDpiForWindow(window_);
    theme::update();
    show_page(page_);
    ShowWindow(window_, SW_SHOWNORMAL);
    SetForegroundWindow(window_);
    MSG message;
    while (!done_ && GetMessageW(&message, nullptr, 0, 0) > 0) {
      if (IsDialogMessageW(window_, &message)) continue;
      TranslateMessage(&message);
      DispatchMessageW(&message);
    }
    DestroyWindow(window_);
    delete_fonts();
    return answer_;
  }

 private:
  // Without WS_CLIPCHILDREN: a group box draws only its frame, and the window has to erase what is behind it.
  static constexpr DWORD kStyle = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;

  int px(int value) const { return MulDiv(value, static_cast<int>(dpi_), 96); }
  const Texts& texts() const { return _wcsnicmp(wizard_.language.c_str(), L"pt", 2) == 0 ? kPortuguese : kEnglish; }

  std::wstring filled(std::wstring text) const {
    const auto put = [&text](const wchar_t* mark, const std::wstring& value) {
      for (std::size_t at = 0; (at = text.find(mark, at)) != std::wstring::npos; at += value.size()) text.replace(at, std::wcslen(mark), value);
    };
    put(L"{new}", wizard_.version);
    put(L"{}", wizard_.name);
    return text;
  }

  void delete_fonts() {
    if (font_) DeleteObject(font_);
    if (bold_) DeleteObject(bold_);
    font_ = bold_ = nullptr;
  }

  HWND add(const wchar_t* type, int id, int x, int y, int w, int h, const wchar_t* text, DWORD style, bool bold = false) {
    const DWORD edge = std::wcscmp(type, L"EDIT") == 0 ? WS_EX_CLIENTEDGE : 0;
    std::wstring shown = filled(text);
#ifdef FORGE_RTL
    // The setup is not translated to a right-to-left language yet: a left-to-right mark keeps the full stop or the colon
    // of an English sentence at its end.
    if (mirrored_) {
      for (std::size_t at = 0; (at = shown.find(L'\n', at)) != std::wstring::npos; at += 2) shown.insert(at, 1, L'\x200E');
      if (!shown.empty() && (shown.back() == L'.' || shown.back() == L':')) shown += L'\x200E';
    }
    // A path reads from left to right in every language: the edit does not take the mirroring of the window. It has to be
    // said before the edit exists, which keeps the alignment it was made with.
    const bool keep_left = mirrored_ && edge;
    const LONG_PTR extended = GetWindowLongPtrW(window_, GWL_EXSTYLE);
    if (keep_left) SetWindowLongPtrW(window_, GWL_EXSTYLE, extended | WS_EX_NOINHERITLAYOUT);
#endif
    const HWND control = CreateWindowExW(edge, type, shown.c_str(), WS_CHILD | WS_VISIBLE | style, px(x), px(y), px(w), px(h), window_,
                                         reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), GetModuleHandleW(nullptr), nullptr);
    SendMessageW(control, WM_SETFONT, reinterpret_cast<WPARAM>(bold ? bold_ : font_), FALSE);
#ifdef FORGE_RTL
    if (keep_left) SetWindowLongPtrW(window_, GWL_EXSTYLE, extended);
#endif
    return control;
  }
  void label(int x, int y, int w, int h, const wchar_t* text, int id = kOther, bool bold = false) { add(L"STATIC", id, x, y, w, h, text, SS_NOPREFIX, bold); }
  void text_on_frame(int x, int y, const wchar_t* text) {
    const HDC dc = GetDC(window_);
    const HGDIOBJ previous = SelectObject(dc, font_);
    RECT size = {};
    DrawTextW(dc, text, -1, &size, DT_CALCRECT | DT_NOPREFIX);
    SelectObject(dc, previous);
    ReleaseDC(window_, dc);
    label(x, y, MulDiv(size.right, 96, static_cast<int>(dpi_)) + 3, 16, text);
  }
  void button(int id, int x, int y, int w, const wchar_t* text) {
    add(L"BUTTON", id, x, y, w, 26, text, WS_TABSTOP | (id == kNext ? BS_DEFPUSHBUTTON : BS_PUSHBUTTON));
  }
  void check(int id, int y, const wchar_t* text, bool on) {
    SendMessageW(add(L"BUTTON", id, 26, y, 308, 24, text, WS_TABSTOP | BS_AUTOCHECKBOX), BM_SETCHECK, on ? BST_CHECKED : BST_UNCHECKED, 0);
  }

  // What the controls of the page say goes to the answers before they are destroyed.
  void collect() {
    if (page_ != Page::Location || !GetDlgItem(window_, kFolder)) return;
    std::wstring folder(static_cast<std::size_t>(GetWindowTextLengthW(GetDlgItem(window_, kFolder))) + 1, L'\0');
    folder.resize(static_cast<std::size_t>(GetDlgItemTextW(window_, kFolder, folder.data(), static_cast<int>(folder.size()))));
    wizard_.folder = folder;
    wizard_.start_menu = IsDlgButtonChecked(window_, kStartMenu) == BST_CHECKED;
    wizard_.desktop = IsDlgButtonChecked(window_, kDesktop) == BST_CHECKED;
  }

  void show_page(Page page) {
    collect();
    page_ = page;
    SendMessageW(window_, WM_SETREDRAW, FALSE, 0);
    while (const HWND child = GetWindow(window_, GW_CHILD)) DestroyWindow(child);
    delete_fonts();
#ifdef FORGE_RTL
    // A mirrored window: the controls made in it from now on are placed from the right, and are mirrored too.
    mirrored_ = rtl_language(wizard_.language);
    const LONG_PTR extended = GetWindowLongPtrW(window_, GWL_EXSTYLE);
    SetWindowLongPtrW(window_, GWL_EXSTYLE, mirrored_ ? extended | WS_EX_LAYOUTRTL : extended & ~static_cast<LONG_PTR>(WS_EX_LAYOUTRTL));
#endif
    NONCLIENTMETRICSW metrics = {};
    metrics.cbSize = sizeof(metrics);
    SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, sizeof(metrics), &metrics, 0, dpi_);
    font_ = CreateFontIndirectW(&metrics.lfMessageFont);
    metrics.lfMessageFont.lfWeight = FW_BOLD;
    bold_ = CreateFontIndirectW(&metrics.lfMessageFont);

    const Texts& t = texts();
    SetWindowTextW(window_, page == Page::Language ? t.language : wizard_.name.c_str());
    resize();
    if (page == Page::Language) language_page(t);
    else wizard_page(t);
    theme::apply(window_);
    SendMessageW(window_, WM_SETREDRAW, TRUE, 0);
    RedrawWindow(window_, nullptr, nullptr, RDW_ERASE | RDW_FRAME | RDW_INVALIDATE | RDW_ALLCHILDREN);
    SetFocus(GetDlgItem(window_, kNext));
  }

  // The window of the page, at the centre of the first one and then around the same point.
  void resize() {
    RECT size = {0, 0, px(page_ == Page::Language ? 404 : 581), px(page_ == Page::Language ? 144 : 401)};
    AdjustWindowRectExForDpi(&size, kStyle, FALSE, WS_EX_CONTROLPARENT, dpi_);
    MONITORINFO monitor = {};
    monitor.cbSize = sizeof(monitor);
    GetMonitorInfoW(MonitorFromWindow(window_, MONITOR_DEFAULTTONEAREST), &monitor);
    RECT around = monitor.rcWork;
    if (IsWindowVisible(window_)) GetWindowRect(window_, &around);
    const int w = size.right - size.left, h = size.bottom - size.top;
    const int x = (around.left + around.right - w) / 2, y = (around.top + around.bottom - h) / 2;
    SetWindowPos(window_, nullptr, x < monitor.rcWork.left ? monitor.rcWork.left : x, y < monitor.rcWork.top ? monitor.rcWork.top : y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
  }

  void language_page(const Texts& t) {
    label(11, 15, 389, 15, t.choose_language);
    const HWND list = add(L"COMBOBOX", kLanguages, 9, 38, 247, 300, L"", WS_TABSTOP | WS_VSCROLL | CBS_DROPDOWNLIST);
    for (const auto& [tag, title] : wizard_.languages) {
      const LRESULT index = SendMessageW(list, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(title.c_str()));
      if (tag == wizard_.language) SendMessageW(list, CB_SETCURSEL, static_cast<WPARAM>(index), 0);
    }
    button(kOpen, 9, 113, 100, t.just_open);
    button(kNext, 215, 113, 88, t.ok);
    button(kCancel, 312, 113, 88, t.cancel);
  }

  void wizard_page(const Texts& t) {
    const bool welcome = page_ == Page::Welcome;
    label(12, 11, 490, 19, welcome ? t.welcome : t.location, kHeader, true);
    if (welcome) {
      label(14, 86, 553, 248, t.welcome_note);
    } else {
      label(18, 32, 490, 30, t.location_note, kHeader);
      label(44, 112, 441, 20, t.location_label);
      add(L"EDIT", kFolder, 44, 146, 376, 23, L"", WS_TABSTOP | ES_AUTOHSCROLL);
      SetDlgItemTextW(window_, kFolder, wizard_.folder.c_str());
      add(L"BUTTON", kBrowse, 436, 144, 96, 28, t.browse, WS_TABSTOP | BS_PUSHBUTTON);
      // The dark look of a group box has black text and a white frame: its title is a text, and paint() draws the frame.
      if (theme::dark()) text_on_frame(36, 88, t.location_group);
      else add(L"BUTTON", kOther, 26, 88, 523, 98, t.location_group, BS_GROUPBOX);
      check(kStartMenu, 210, t.start_menu, wizard_.start_menu);
      check(kDesktop, 234, t.desktop, wizard_.desktop);
    }
    if (!theme::dark()) add(L"STATIC", kOther, 0, 344, 581, 2, L"", SS_ETCHEDHORZ);  // in dark, paint() draws a line
    if (welcome) button(kOpen, 14, 362, 100, t.just_open);
    if (!welcome || !wizard_.languages.empty()) button(kBack, 291, 362, 88, t.back);
    button(kNext, 378, 362, 88, welcome ? t.next : t.install);
    button(kCancel, 480, 362, 88, t.cancel);
  }

  void finish(Wizard::Answer answer) {
    collect();
    answer_ = answer;
    done_ = true;
    PostMessageW(window_, WM_NULL, 0, 0);
  }

  void next() {
    if (page_ == Page::Language) return show_page(Page::Welcome);
    if (page_ == Page::Welcome) return show_page(Page::Location);
    collect();
    std::wstring& folder = wizard_.folder;
    while (folder.size() > 3 && (folder.back() == L'\\' || folder.back() == L' ')) folder.pop_back();
    const bool full = folder.size() > 3 && ((folder[1] == L':' && folder[2] == L'\\') || folder.compare(0, 2, L"\\\\") == 0);
    if (full) return finish(Wizard::Answer::Install);
    MessageBeep(MB_ICONWARNING);
    SetFocus(GetDlgItem(window_, kFolder));
  }

  void browse() {
    const bool com = SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED));
    IFileOpenDialog* dialog = nullptr;
    if (SUCCEEDED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&dialog)))) {
      dialog->SetOptions(FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM);
      IShellItem* item = nullptr;
      PWSTR path = nullptr;
      if (SUCCEEDED(dialog->Show(window_)) && SUCCEEDED(dialog->GetResult(&item))) {
        if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &path))) {
          std::wstring folder = path;
          CoTaskMemFree(path);
          if (folder.back() != L'\\') folder += L'\\';
          SetDlgItemTextW(window_, kFolder, (folder + wizard_.folder_name).c_str());
        }
        item->Release();
      }
      dialog->Release();
    }
    if (com) CoUninitialize();
  }

  void command(int id, int event) {
    switch (id) {
      case kNext: return next();
      case kCancel: return finish(Wizard::Answer::Cancel);
      case kOpen: return finish(Wizard::Answer::JustOpen);
      case kBack: return show_page(page_ == Page::Location ? Page::Welcome : Page::Language);
      case kBrowse: return browse();
      case kLanguages:
        if (event != CBN_SELCHANGE) return;
        wizard_.language = wizard_.languages[static_cast<std::size_t>(SendDlgItemMessageW(window_, kLanguages, CB_GETCURSEL, 0, 0))].first;
        PostMessageW(window_, kRebuild, 0, 0);  // later: this message comes from a control that goes away
        return;
      default: return;
    }
  }

  static HBRUSH brush(HDC dc, int index) {
    SetDCBrushColor(dc, theme::color(index));
    return static_cast<HBRUSH>(GetStockObject(DC_BRUSH));
  }

  // The dark look of a check box has black text too: this draws the same box with the text in white.
  LRESULT draw_check(const NMCUSTOMDRAW& draw) const {
    const HWND control = draw.hdr.hwndFrom;
    if (!theme::dark() || draw.dwDrawStage != CDDS_PREPAINT || (GetWindowLongPtrW(control, GWL_STYLE) & BS_TYPEMASK) != BS_AUTOCHECKBOX) return CDRF_DODEFAULT;
    RECT area = draw.rc;
    FillRect(draw.hdc, &area, brush(draw.hdc, COLOR_3DFACE));
    const HTHEME look = OpenThemeData(control, L"Button");
    const int state = (SendMessageW(control, BM_GETCHECK, 0, 0) == BST_CHECKED ? CBS_CHECKEDNORMAL : CBS_UNCHECKEDNORMAL) +
                      (draw.uItemState & CDIS_SELECTED ? 2 : draw.uItemState & CDIS_HOT ? 1 : 0);
    SIZE box = {px(13), px(13)};
    if (look) GetThemePartSize(look, draw.hdc, BP_CHECKBOX, state, nullptr, TS_DRAW, &box);
    const int top = (area.top + area.bottom - box.cy) / 2;
    const RECT place = {area.left, top, area.left + box.cx, top + box.cy};
    if (look) DrawThemeBackground(look, draw.hdc, BP_CHECKBOX, state, &place, nullptr);
    if (look) CloseThemeData(look);
    wchar_t text[128] = L"";
    GetWindowTextW(control, text, 128);
    area.left += box.cx + px(3);
    SetBkMode(draw.hdc, TRANSPARENT);
    SetTextColor(draw.hdc, theme::color(COLOR_BTNTEXT));
    const LRESULT hidden = SendMessageW(control, WM_QUERYUISTATE, 0, 0);
    const UINT format = DT_SINGLELINE | DT_VCENTER | (hidden & UISF_HIDEACCEL ? DT_HIDEPREFIX : 0);
    DrawTextW(draw.hdc, text, -1, &area, format);
    if ((draw.uItemState & CDIS_FOCUS) && !(hidden & UISF_HIDEFOCUS)) {
      RECT around = area;
      DrawTextW(draw.hdc, text, -1, &around, DT_SINGLELINE | DT_CALCRECT);
      around = {area.left - 1, (area.top + area.bottom - around.bottom + around.top) / 2, around.right + 1, (area.top + area.bottom + around.bottom - around.top) / 2};
      DrawFocusRect(draw.hdc, &around);
    }
    return CDRF_SKIPDEFAULT;
  }

  void paint() {
    PAINTSTRUCT info;
    const HDC dc = BeginPaint(window_, &info);
    if (page_ != Page::Language) {
      const RECT band = {0, 0, px(581), px(kBand)};
      FillRect(dc, &band, brush(dc, COLOR_WINDOW));
      if (theme::dark()) {
        const RECT line = {0, px(344), px(581), px(344) + 1};
        FillRect(dc, &line, brush(dc, COLOR_BTNSHADOW));
        const RECT frame = {px(26), px(96), px(549), px(186)};
        if (page_ == Page::Location) FrameRect(dc, &frame, brush(dc, COLOR_BTNSHADOW));
      }
      const HINSTANCE instance = GetModuleHandleW(nullptr);
#ifdef FORGE_RTL
      if (mirrored_) SetLayout(dc, LAYOUT_RTL | LAYOUT_BITMAPORIENTATIONPRESERVED);  // the app's icon keeps its sides
#endif
      if (const HANDLE icon = LoadImageW(instance, MAKEINTRESOURCEW(1), IMAGE_ICON, px(32), px(32), 0)) {
        DrawIconEx(dc, px(525), px(15), static_cast<HICON>(icon), px(32), px(32), 0, nullptr, DI_NORMAL);
        DestroyIcon(static_cast<HICON>(icon));
      }
    }
    EndPaint(window_, &info);
  }

  static LRESULT CALLBACK procedure(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    if (message == WM_NCCREATE) SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(reinterpret_cast<CREATESTRUCTW*>(lparam)->lpCreateParams));
    Window* self = reinterpret_cast<Window*>(GetWindowLongPtrW(window, GWLP_USERDATA));
    if (self && self->window_) {
      switch (message) {
        case WM_COMMAND: self->command(LOWORD(wparam), HIWORD(wparam)); return 0;
        case WM_CLOSE: self->finish(Wizard::Answer::Cancel); return 0;
        case WM_PAINT: self->paint(); return 0;
        case DM_GETDEFID: return MAKELRESULT(kNext, DC_HASDEFID);
        case WM_CTLCOLORSTATIC:
        case WM_CTLCOLORBTN:
        case WM_CTLCOLOREDIT:
        case WM_CTLCOLORLISTBOX: {
          const HDC dc = reinterpret_cast<HDC>(wparam);
          const bool field = message == WM_CTLCOLOREDIT || message == WM_CTLCOLORLISTBOX || GetDlgCtrlID(reinterpret_cast<HWND>(lparam)) == kHeader;
          if (!theme::dark() && (!field || message != WM_CTLCOLORSTATIC)) break;
          SetTextColor(dc, theme::color(COLOR_WINDOWTEXT));
          SetBkColor(dc, theme::color(field ? COLOR_WINDOW : COLOR_3DFACE));
          return reinterpret_cast<LRESULT>(brush(dc, field ? COLOR_WINDOW : COLOR_3DFACE));
        }
        case WM_ERASEBKGND: {
          if (!theme::dark()) break;
          RECT area;
          GetClientRect(window, &area);
          FillRect(reinterpret_cast<HDC>(wparam), &area, brush(reinterpret_cast<HDC>(wparam), COLOR_3DFACE));
          return 1;
        }
        case WM_NOTIFY:
          if (reinterpret_cast<const NMHDR*>(lparam)->code == static_cast<UINT>(NM_CUSTOMDRAW)) return self->draw_check(*reinterpret_cast<const NMCUSTOMDRAW*>(lparam));
          break;
        case WM_SETTINGCHANGE:
        case WM_SYSCOLORCHANGE:
        case WM_THEMECHANGED:
          if (theme::changes(message, lparam) && theme::update()) PostMessageW(window, kRebuild, 0, 0);
          break;
        case WM_DPICHANGED:
          self->dpi_ = HIWORD(wparam);
          self->show_page(self->page_);
          return 0;
        case WM_ACTIVATE:
          if (LOWORD(wparam) == WA_INACTIVE) self->focus_ = GetFocus();
          else SetFocus(IsWindow(self->focus_) ? self->focus_ : GetDlgItem(window, kNext));
          return 0;
        case kRebuild:
          self->show_page(self->page_);
          if (self->page_ == Page::Language) SetFocus(GetDlgItem(window, kLanguages));
          return 0;
        default: break;
      }
    }
    return DefWindowProcW(window, message, wparam, lparam);
  }

  Wizard& wizard_;
  Page page_;
  Wizard::Answer answer_ = Wizard::Answer::Cancel;
  bool done_ = false;
  HWND window_ = nullptr;
  HWND focus_ = nullptr;
  UINT dpi_ = 96;
  HFONT font_ = nullptr;
  HFONT bold_ = nullptr;
#ifdef FORGE_RTL
  bool mirrored_ = false;  // the chosen language is written right to left
#endif
};

}  // namespace

Wizard::Answer run_wizard(Wizard& wizard) { return Window(wizard).run(); }
#endif

}  // namespace forge_app
