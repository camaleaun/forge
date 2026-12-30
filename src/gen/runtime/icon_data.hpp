// The drawings of an app with icons, resolved from its .svg files at build time (forge_icons.hpp holds them).
// The app carries no SVG reader: each target only draws these paths.
#pragma once
#include <cstdint>

namespace forge_icons {

enum Command : std::uint8_t { kMove, kLine, kCubic, kClose };  // followed by 1, 1, 3 and 0 points
enum Paint : std::uint8_t { kSolid, kCurrent, kLinear };      // kCurrent: the color of the text where the icon is

// Colors are 0xRRGGBBAA, not premultiplied.
struct Stop {
  float offset;
  std::uint32_t rgba;
};

struct Path {
  const std::uint8_t* commands;
  const std::int16_t* points;  // x, y in units of Icon::unit, from the top left corner
  std::uint16_t command_count;
  bool evenodd;
  Paint paint;
  std::uint32_t rgba;  // kSolid: the color; kCurrent: only its alpha counts
  const Stop* stops;
  std::uint8_t stop_count;
  float line[4];  // kLinear: x1, y1, x2, y2
  float stroke;   // the width of a stroke; 0: the path is filled
  float miter;
  std::uint8_t cap;   // 0 butt, 1 round, 2 square
  std::uint8_t join;  // 0 miter, 1 round, 2 bevel
};

struct Icon {
  float width, height;  // the drawing keeps this shape, centered in the room it gets
  float unit;
  const Path* paths;
  std::uint16_t path_count;
};

}  // namespace forge_icons
