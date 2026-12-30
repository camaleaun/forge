// Draws the icons of the app with Core Graphics, at any size and scale.
#pragma once
#import <Cocoa/Cocoa.h>

#include <algorithm>

#include "icon_data.hpp"

namespace forge_icons {

inline CGFloat channel(std::uint32_t rgba, int shift) { return static_cast<CGFloat>((rgba >> shift) & 0xff) / 255; }

inline void add_path(CGContextRef context, const Icon& icon, const Path& path) {
  const std::int16_t* p = path.points;
  const auto x = [&](int i) { return static_cast<CGFloat>(p[2 * i]) * icon.unit; };
  const auto y = [&](int i) { return static_cast<CGFloat>(p[2 * i + 1]) * icon.unit; };
  CGContextBeginPath(context);
  for (int i = 0; i < path.command_count; ++i) {
    switch (path.commands[i]) {
      case kMove: CGContextMoveToPoint(context, x(0), y(0)), p += 2; break;
      case kLine: CGContextAddLineToPoint(context, x(0), y(0)), p += 2; break;
      case kCubic: CGContextAddCurveToPoint(context, x(0), y(0), x(1), y(1), x(2), y(2)), p += 6; break;
      default: CGContextClosePath(context); break;
    }
  }
}

inline void draw_gradient(CGContextRef context, const Path& path) {
  CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGFloat components[64 * 4], offsets[64];
  const int count = std::min<int>(path.stop_count, 64);
  for (int i = 0; i < count; ++i) {
    for (int c = 0; c < 4; ++c) components[4 * i + c] = channel(path.stops[i].rgba, 24 - 8 * c);
    offsets[i] = path.stops[i].offset;
  }
  CGGradientRef gradient = CGGradientCreateWithColorComponents(space, components, offsets, static_cast<std::size_t>(count));
  CGContextDrawLinearGradient(context, gradient, CGPointMake(path.line[0], path.line[1]), CGPointMake(path.line[2], path.line[3]),
                              kCGGradientDrawsBeforeStartLocation | kCGGradientDrawsAfterEndLocation);
  CGGradientRelease(gradient);
  CGColorSpaceRelease(space);
}

// Draws into `area` of a context whose y grows downwards. `current` is the color of currentColor.
inline void draw(CGContextRef context, const Icon& icon, CGRect area, CGColorRef current) {
  const CGFloat scale = std::min(area.size.width / icon.width, area.size.height / icon.height);
  CGContextSaveGState(context);
  CGContextTranslateCTM(context, area.origin.x + (area.size.width - icon.width * scale) / 2, area.origin.y + (area.size.height - icon.height * scale) / 2);
  CGContextScaleCTM(context, scale, scale);
  CGContextClipToRect(context, CGRectMake(0, 0, icon.width, icon.height));
  for (int i = 0; i < icon.path_count; ++i) {
    const Path& path = icon.paths[i];
    const bool stroke = path.stroke > 0;
    CGContextSaveGState(context);
    if (stroke) {
      CGContextSetLineWidth(context, path.stroke);
      CGContextSetMiterLimit(context, path.miter);
      CGContextSetLineCap(context, path.cap == 1 ? kCGLineCapRound : path.cap == 2 ? kCGLineCapSquare : kCGLineCapButt);
      CGContextSetLineJoin(context, path.join == 1 ? kCGLineJoinRound : path.join == 2 ? kCGLineJoinBevel : kCGLineJoinMiter);
    }
    add_path(context, icon, path);
    if (path.paint == kLinear) {
      if (stroke) CGContextReplacePathWithStrokedPath(context);
      if (path.evenodd && !stroke) CGContextEOClip(context);
      else CGContextClip(context);
      draw_gradient(context, path);
    } else {
      CGColorRef color = path.paint == kCurrent ? CGColorCreateCopyWithAlpha(current, CGColorGetAlpha(current) * channel(path.rgba, 0))
                                                : CGColorCreateSRGB(channel(path.rgba, 24), channel(path.rgba, 16), channel(path.rgba, 8), channel(path.rgba, 0));
      if (stroke) {
        CGContextSetStrokeColorWithColor(context, color);
        CGContextStrokePath(context);
      } else {
        CGContextSetFillColorWithColor(context, color);
        CGContextDrawPath(context, path.evenodd ? kCGPathEOFill : kCGPathFill);
      }
      CGColorRelease(color);
    }
    CGContextRestoreGState(context);
  }
  CGContextRestoreGState(context);
}

// Whether every paint is currentColor: then the system may color the image itself (a template image).
inline bool monochrome(const Icon& icon) {
  for (int i = 0; i < icon.path_count; ++i)
    if (icon.paths[i].paint != kCurrent) return false;
  return icon.path_count > 0;
}

// An image drawn when shown, so it is sharp at every scale. Without a color, currentColor is the text color.
inline NSImage* image(const Icon& icon, CGFloat width, CGFloat height, NSColor* color) {
  const Icon* data = &icon;
  NSImage* result = [NSImage imageWithSize:NSMakeSize(width, height)
                                   flipped:YES
                            drawingHandler:^BOOL(NSRect area) {
                              draw([[NSGraphicsContext currentContext] CGContext], *data, NSRectToCGRect(area), [(color ? color : [NSColor controlTextColor]) CGColor]);
                              return YES;
                            }];
  [result setTemplate:color == nil && monochrome(icon)];
  return result;
}

}  // namespace forge_icons
