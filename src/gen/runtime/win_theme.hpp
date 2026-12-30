// Light or dark, as the user chose in Windows. Used by the window of the app and by the install wizard.
#pragma once
#include <windows.h>

namespace forge::win::theme {

// Reads the choice of the system again; true when it changed. FORGE_APPEARANCE=light|dark replaces it, for tests.
// Dark needs Windows 10 1903 or later; with a high contrast theme the colors of that theme are used.
bool update();
bool changes(UINT message, LPARAM lparam);  // whether the message says that the choice may have changed

bool dark();
COLORREF color(int index);           // GetSysColor, or its dark counterpart
void apply(HWND window);             // the title bar of a window and the look of all its controls
void apply_to_control(HWND control);  // a control made later

}  // namespace forge::win::theme
