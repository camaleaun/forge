// The Windows driver of icon_driver.mm: Direct2D into a 32 bit bitmap, written out as premultiplied RGBA.
#include <windows.h>

#include <cstdio>
#include <cstdlib>

#include "forge_icons.hpp"
#include "win_icon.hpp"

int main(int, char** argv) {
  const int size = std::atoi(argv[1]);
  BITMAPINFO info = {};
  info.bmiHeader.biSize = sizeof(info.bmiHeader);
  info.bmiHeader.biWidth = size;
  info.bmiHeader.biHeight = -size;
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  for (const forge_icons::Icon* icon : forge_icons_all) {
    void* bits = nullptr;
    const HDC dc = CreateCompatibleDC(nullptr);
    const HBITMAP bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
    const HGDIOBJ previous = SelectObject(dc, bitmap);
    forge::win::draw_icon(dc, {0, 0, size, size}, *icon, 0x000000ff);
    GdiFlush();
    const unsigned char* pixel = static_cast<const unsigned char*>(bits);
    for (int i = 0; i < size * size; ++i, pixel += 4) {
      const unsigned char rgba[4] = {pixel[2], pixel[1], pixel[0], pixel[3]};
      std::fwrite(rgba, 1, 4, stdout);
    }
    SelectObject(dc, previous);
    DeleteObject(bitmap);
    DeleteDC(dc);
  }
}
