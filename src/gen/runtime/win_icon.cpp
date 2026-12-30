#include "win_icon.hpp"

#include <objbase.h>

#include <d2d1.h>

#include <algorithm>

namespace forge::win {
namespace {

template <class T>
void release(T*& object) {
  if (object) object->Release();
  object = nullptr;
}

D2D1_COLOR_F color(std::uint32_t rgba, float opacity = 1) {
  const auto channel = [rgba](int shift) { return static_cast<float>((rgba >> shift) & 0xff) / 255; };
  return D2D1::ColorF(channel(24), channel(16), channel(8), channel(0) * opacity);
}

// Made on first use and kept: a factory and a software target that draws into GDI device contexts.
ID2D1Factory* g_factory = nullptr;
ID2D1DCRenderTarget* g_target = nullptr;

bool ready() {
  if (!g_factory && FAILED(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, &g_factory))) return false;
  if (g_target) return true;
  const D2D1_RENDER_TARGET_PROPERTIES properties = D2D1::RenderTargetProperties(
      D2D1_RENDER_TARGET_TYPE_SOFTWARE, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
  return SUCCEEDED(g_factory->CreateDCRenderTarget(&properties, &g_target));
}

ID2D1PathGeometry* geometry_of(const forge_icons::Icon& icon, const forge_icons::Path& path) {
  ID2D1PathGeometry* geometry = nullptr;
  ID2D1GeometrySink* sink = nullptr;
  if (FAILED(g_factory->CreatePathGeometry(&geometry))) return nullptr;
  if (FAILED(geometry->Open(&sink))) {
    release(geometry);
    return nullptr;
  }
  sink->SetFillMode(path.evenodd ? D2D1_FILL_MODE_ALTERNATE : D2D1_FILL_MODE_WINDING);
  const std::int16_t* p = path.points;
  const auto point = [&](int i) { return D2D1::Point2F(static_cast<float>(p[2 * i]) * icon.unit, static_cast<float>(p[2 * i + 1]) * icon.unit); };
  D2D1_POINT_2F start = {}, now = {};
  bool open = false;
  // A figure may continue after it was closed, from its first point.
  const auto ensure = [&] {
    if (!open) sink->BeginFigure(now, D2D1_FIGURE_BEGIN_FILLED), open = true;
  };
  const auto finish = [&](D2D1_FIGURE_END end) {
    if (open) sink->EndFigure(end), open = false;
  };
  for (int i = 0; i < path.command_count; ++i) {
    switch (path.commands[i]) {
      case forge_icons::kMove:
        finish(D2D1_FIGURE_END_OPEN);
        start = now = point(0), p += 2;
        break;
      case forge_icons::kLine: ensure(), now = point(0), sink->AddLine(now), p += 2; break;
      case forge_icons::kCubic:
        ensure();
        sink->AddBezier(D2D1::BezierSegment(point(0), point(1), point(2)));
        now = point(2), p += 6;
        break;
      default: finish(D2D1_FIGURE_END_CLOSED), now = start; break;
    }
  }
  finish(D2D1_FIGURE_END_OPEN);
  const HRESULT closed = sink->Close();
  release(sink);
  if (FAILED(closed)) release(geometry);
  return geometry;
}

ID2D1Brush* brush_of(const forge_icons::Path& path, std::uint32_t current) {
  if (path.paint != forge_icons::kLinear) {
    const D2D1_COLOR_F solid = path.paint == forge_icons::kCurrent ? color(current, static_cast<float>(path.rgba & 0xff) / 255) : color(path.rgba);
    ID2D1SolidColorBrush* brush = nullptr;
    g_target->CreateSolidColorBrush(solid, &brush);
    return brush;
  }
  D2D1_GRADIENT_STOP stops[64];
  const UINT32 count = std::min<UINT32>(path.stop_count, 64);
  for (UINT32 i = 0; i < count; ++i) stops[i] = D2D1::GradientStop(path.stops[i].offset, color(path.stops[i].rgba));
  ID2D1GradientStopCollection* collection = nullptr;
  if (FAILED(g_target->CreateGradientStopCollection(stops, count, &collection))) return nullptr;
  ID2D1LinearGradientBrush* brush = nullptr;
  g_target->CreateLinearGradientBrush(D2D1::LinearGradientBrushProperties(D2D1::Point2F(path.line[0], path.line[1]), D2D1::Point2F(path.line[2], path.line[3])),
                                      collection, &brush);
  release(collection);
  return brush;
}

ID2D1StrokeStyle* stroke_of(const forge_icons::Path& path) {
  const D2D1_CAP_STYLE cap = path.cap == 1 ? D2D1_CAP_STYLE_ROUND : path.cap == 2 ? D2D1_CAP_STYLE_SQUARE : D2D1_CAP_STYLE_FLAT;
  // MITER_OR_BEVEL is what SVG does beyond the limit.
  const D2D1_LINE_JOIN join = path.join == 1 ? D2D1_LINE_JOIN_ROUND : path.join == 2 ? D2D1_LINE_JOIN_BEVEL : D2D1_LINE_JOIN_MITER_OR_BEVEL;
  ID2D1StrokeStyle* style = nullptr;
  g_factory->CreateStrokeStyle(D2D1::StrokeStyleProperties(cap, cap, cap, join, path.miter), nullptr, 0, &style);
  return style;
}

}  // namespace

void draw_icon(HDC dc, const RECT& area, const forge_icons::Icon& icon, std::uint32_t current) {
  const float width = static_cast<float>(area.right - area.left), height = static_cast<float>(area.bottom - area.top);
  if (width <= 0 || height <= 0 || !ready() || FAILED(g_target->BindDC(dc, &area))) return;
  const float scale = std::min(width / icon.width, height / icon.height);
  g_target->BeginDraw();
  g_target->SetTransform(D2D1::Matrix3x2F::Scale(scale, scale) *
                         D2D1::Matrix3x2F::Translation((width - icon.width * scale) / 2, (height - icon.height * scale) / 2));
  g_target->PushAxisAlignedClip(D2D1::RectF(0, 0, icon.width, icon.height), D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
  for (int i = 0; i < icon.path_count; ++i) {
    const forge_icons::Path& path = icon.paths[i];
    ID2D1PathGeometry* geometry = geometry_of(icon, path);
    ID2D1Brush* brush = brush_of(path, current);
    if (geometry && brush) {
      if (path.stroke > 0) {
        ID2D1StrokeStyle* style = stroke_of(path);
        g_target->DrawGeometry(geometry, brush, path.stroke, style);
        release(style);
      } else {
        g_target->FillGeometry(geometry, brush);
      }
    }
    release(brush);
    release(geometry);
  }
  g_target->PopAxisAlignedClip();
  if (g_target->EndDraw() == static_cast<HRESULT>(D2DERR_RECREATE_TARGET)) release(g_target);
}

HICON make_icon(const forge_icons::Icon& icon, int width, int height, std::uint32_t current) {
  BITMAPINFO info = {};
  info.bmiHeader.biSize = sizeof(info.bmiHeader);
  info.bmiHeader.biWidth = width;
  info.bmiHeader.biHeight = -height;  // top down
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  void* bits = nullptr;
  const HDC dc = CreateCompatibleDC(nullptr);
  const HBITMAP color_bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
  HICON result = nullptr;
  if (color_bitmap) {
    const HGDIOBJ previous = SelectObject(dc, color_bitmap);
    draw_icon(dc, {0, 0, width, height}, icon, current);
    GdiFlush();
    SelectObject(dc, previous);
    // Direct2D leaves premultiplied pixels; an icon wants the plain color beside the alpha.
    std::uint8_t* pixel = static_cast<std::uint8_t*>(bits);
    for (int i = 0; i < width * height; ++i, pixel += 4)
      if (const int alpha = pixel[3]; alpha > 0 && alpha < 255)
        for (int c = 0; c < 3; ++c) pixel[c] = static_cast<std::uint8_t>(std::min(255, (pixel[c] * 255 + alpha / 2) / alpha));
    const HBITMAP mask = CreateBitmap(width, height, 1, 1, nullptr);
    ICONINFO parts = {TRUE, 0, 0, mask, color_bitmap};
    result = CreateIconIndirect(&parts);
    DeleteObject(mask);
    DeleteObject(color_bitmap);
  }
  DeleteDC(dc);
  return result;
}

}  // namespace forge::win
