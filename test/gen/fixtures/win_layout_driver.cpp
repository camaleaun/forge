// Prints the rectangles that the Windows layout engine gives to small trees. Usage: win_layout_driver CASE [WIDTH HEIGHT]
#include <cstdio>
#include <cstdlib>
#include <string>

#include "win_layout.hpp"

using namespace forge::win;

namespace {

Item box(bool horizontal, int gap = 0, Sides padding = {}, Align align = Align::Stretch, Justify justify = Justify::Start) {
  Item item;
  item.style.horizontal = horizontal;
  item.style.gap = gap;
  item.style.padding = padding;
  item.style.align = align;
  item.style.justify = justify;
  return item;
}

Item leaf(int width, int height, bool grow = false) {
  Item item;
  item.content = {width, height};
  item.style.grow = grow;
  return item;
}

Item sized(int width, int height) {
  Item item = leaf(40, 15);
  item.style.width = width;
  item.style.height = height;
  return item;
}

// A paragraph of 250px on one line of 15px, as a control would report it when narrowed.
int paragraph_height(const void*, int width) { return (250 + width - 1) / width * 15; }

void show(const char* name, const Item& item) { std::printf("%s %d %d %d %d\n", name, item.rect.x, item.rect.y, item.rect.w, item.rect.h); }

}  // namespace

int main(int argc, char** argv) {
  const std::string name = argc > 1 ? argv[1] : "";
  const int width = argc > 3 ? std::atoi(argv[2]) : 600;
  const int height = argc > 3 ? std::atoi(argv[3]) : 440;
  if (name == "greeting") {  // the second screen of hello-forge
    Item root = box(false), content = box(false, 12, {16, 16, 16, 16}), divider = leaf(0, 0), footer = box(true, 0, {25, 14, 14, 14}, Align::Stretch, Justify::Between);
    Item message = leaf(90, 20), greet = sized(120, 24), back = sized(85, 24), close = sized(85, 24);
    content.style.grow = true;
    divider.style.height = 1;
    content.children = {&message, &greet};
    footer.children = {&back, &close};
    root.children = {&content, &divider, &footer};
    arrange(root, {0, 0, width, height});
    show("content", content), show("message", message), show("greet", greet), show("divider", divider), show("footer", footer), show("back", back), show("close", close);
  } else if (name == "language") {  // the first screen, with the download bar hidden or shown
    for (const bool hidden : {true, false}) {
      Item root = box(false), content = box(false, 8, {10, 12, 0, 12}), footer = box(true, 12, {7, 7, 7, 7}, Align::Stretch, Justify::End);
      Item prompt = leaf(150, 15), select = sized(255, 22), bar = leaf(100, 15), ok = sized(85, 24), cancel = sized(85, 24);
      content.style.grow = true;
      bar.style.height = 12;
      bar.hidden = hidden;
      content.children = {&prompt, &select, &bar};
      footer.children = {&ok, &cancel};
      root.children = {&content, &footer};
      arrange(root, {0, 0, 420, 180});
      show("prompt", prompt), show("select", select), show("bar", bar), show("ok", ok), show("cancel", cancel);
    }
  } else if (name == "rtl") {  // a right-to-left window: left and right of the paddings swapped, arranged, then reflected
    Item root = box(false, 0, {10, 30, 10, 5}), child = leaf(40, 10), end = leaf(40, 10), row = box(true, 8), a = leaf(60, 20), b = leaf(60, 20);
    Item ends = box(false, 0, {}, Align::End);
    ends.children = {&end};
    row.children = {&a, &b};
    child.style.width = 100;
    root.children = {&child, &row, &ends};
    mirror_padding(root);
    arrange(root, {0, 0, 300, 200});
    mirror(root, 300);
    show("child", child), show("a", a), show("b", b), show("end", end);
    std::printf("padding %d %d\n", root.style.padding.left, root.style.padding.right);
  } else if (name == "isolates") {
    const std::wstring shown = shown_isolates(L"x\x2068" L"12\x2069 \x2068\x05D0\x2069 \x2068\x0661" L"b\x2069");
    for (std::size_t i = 0; i < shown.size(); ++i) std::printf("%s%x", i ? " " : "", static_cast<unsigned>(shown[i]));
    std::printf("\n");
  } else if (name == "align") {
    for (const Align align : {Align::Start, Align::Center, Align::End, Align::Stretch}) {
      Item root = box(false, 0, {}, align), child = leaf(40, 10);
      root.children = {&child};
      arrange(root, {0, 0, 100, 50});
      show("child", child);
    }
  } else if (name == "justify") {
    for (const Justify justify : {Justify::Start, Justify::Center, Justify::End, Justify::Between}) {
      Item root = box(true, 10, {}, Align::Start, justify), a = leaf(20, 10), b = leaf(20, 10), c = leaf(20, 10);
      root.children = {&a, &b, &c};
      arrange(root, {0, 0, 200, 50});
      show("a", a), show("b", b), show("c", c);
    }
  } else if (name == "grow") {  // two children share the free space; the odd pixel is not lost
    Item root = box(true, 5), a = leaf(20, 10, true), b = leaf(20, 10, true), c = leaf(30, 10);
    root.children = {&a, &b, &c};
    arrange(root, {0, 0, 201, 50});
    show("a", a), show("b", b), show("c", c);
  } else if (name == "small") {  // more content than room: nothing gets a negative size
    Item root = box(false, 5, {10, 10, 10, 10}, Align::Stretch, Justify::Center), a = leaf(20, 30), b = leaf(20, 30, true);
    root.children = {&a, &b};
    arrange(root, {0, 0, 15, 20});
    show("a", a), show("b", b);
  } else if (name == "wrap") {  // a text that wraps takes the width there is and grows downwards
    for (const Align align : {Align::Start, Align::Stretch}) {
      Item root = box(false, 4, {10, 10, 10, 10}, align), text = leaf(250, 15), next = leaf(40, 10);
      text.wrap = paragraph_height;
      root.children = {&text, &next};
      arrange(root, {0, 0, 120, 200});
      show("text", text), show("next", next);
    }
    Item row = box(true, 10), label = leaf(60, 15), text = leaf(250, 15);
    text.wrap = paragraph_height;
    row.children = {&label, &text};
    arrange(row, {0, 0, 170, 100});
    show("label", label), show("text", text);
    const Size size = measure(row, 170);
    std::printf("size %d %d\n", size.w, size.h);
  } else if (name == "measure") {  // the natural size of a nested box
    Item root = box(false, 4, {1, 2, 3, 4}), row = box(true, 6), a = leaf(10, 11), alone = leaf(10, 11), b = leaf(12, 13), hidden = leaf(500, 500);
    hidden.hidden = true;
    row.children = {&a, &b, &hidden};
    root.children = {&row, &alone};  // an item has one parent
    const Size size = measure(root);
    std::printf("size %d %d\n", size.w, size.h);
  }
  return 0;
}
