// The Linux driver of icon_driver.mm: Cairo into an image surface, written out as premultiplied RGBA.
#include <cstdio>
#include <cstdlib>

#include "forge_icons.hpp"
#include "icon_linux.hpp"

int main(int, char** argv) {
  const int size = std::atoi(argv[1]);
  const GdkRGBA black = {0, 0, 0, 1};
  for (const forge_icons::Icon* icon : forge_icons_all) {
    cairo_surface_t* surface = cairo_image_surface_create(CAIRO_FORMAT_ARGB32, size, size);
    cairo_t* cr = cairo_create(surface);
    forge_icons::draw(cr, *icon, 0, 0, size, size, black);
    cairo_destroy(cr);
    cairo_surface_flush(surface);
    const unsigned char* data = cairo_image_surface_get_data(surface);
    for (int y = 0; y < size; ++y) {
      const unsigned char* row = data + y * cairo_image_surface_get_stride(surface);
      for (int x = 0; x < size; ++x) {
        const unsigned char rgba[4] = {row[4 * x + 2], row[4 * x + 1], row[4 * x], row[4 * x + 3]};  // little endian ARGB
        std::fwrite(rgba, 1, 4, stdout);
      }
    }
    cairo_surface_destroy(surface);
  }
}
