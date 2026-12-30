// Draws the icons of the app with Direct2D (GDI does not smooth curves). Only apps with icons build this.
#pragma once
#include <windows.h>

#include <cstdint>

#include "icon_data.hpp"

namespace forge::win {

// Draws over what `area` of `dc` has. `current` (0xRRGGBBAA) is the color of currentColor.
void draw_icon(HDC dc, const RECT& area, const forge_icons::Icon& icon, std::uint32_t current);

// The icon alone on a transparent background, width x height pixels, as a button takes it. The caller destroys it.
HICON make_icon(const forge_icons::Icon& icon, int width, int height, std::uint32_t current);

}  // namespace forge::win
