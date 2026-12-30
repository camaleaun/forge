// Draws every icon of forge_icons.hpp into a transparent bitmap of argv[1] pixels, with black as currentColor, and
// writes the premultiplied RGBA of each one to stdout.
#import <Cocoa/Cocoa.h>

#include <cstdio>
#include <cstdlib>
#include <vector>

#include "forge_icons.hpp"
#include "icon_macos.hpp"

int main(int, char** argv) {
  @autoreleasepool {
    const int size = std::atoi(argv[1]);
    CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGColorRef black = CGColorCreateSRGB(0, 0, 0, 1);
    for (const forge_icons::Icon* icon : forge_icons_all) {
      std::vector<unsigned char> pixels(static_cast<std::size_t>(size) * size * 4);
      CGContextRef context = CGBitmapContextCreate(pixels.data(), size, size, 8, size * 4, space, static_cast<uint32_t>(kCGImageAlphaPremultipliedLast));
      CGContextTranslateCTM(context, 0, size);
      CGContextScaleCTM(context, 1, -1);
      forge_icons::draw(context, *icon, CGRectMake(0, 0, size, size), black);
      CGContextRelease(context);
      std::fwrite(pixels.data(), 1, pixels.size(), stdout);
    }
  }
}
