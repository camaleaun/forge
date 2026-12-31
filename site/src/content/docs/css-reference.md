---
title: CSS reference
description: "The exact CSS subset forge supports: selectors, properties, values and units, and the file:line:column errors for everything else."
order: 3
---

# CSS reference

`App.css` is parsed by a small CSS-subset parser. Anything outside the subset is an error, never silently ignored.

## Selectors

- Element selectors: `window`, `view`, `steps`, `step`, `text`, `button`, `select`, `progress`, `icon`. `steps` has no style of its own; `step` takes the same layout properties as `view`, except `width` and `height` (they come from the `<step>` attributes).
- Class selectors: `.message`.
- Id selectors: `#title`.
- Comma-separated lists: `text, button`.

Specificity is `#id` over `.class` over element; for equal specificity the later rule wins. Not supported: combinators (descendant, child, sibling), pseudo-classes, attribute selectors, at-rules other than `@only`, `@except` and `@media` below (`@import`... are errors), `!important`, and CSS variables.

## Units and values

- Lengths are **`px` only** (a bare `0` is allowed). No `em`, `rem`, `%`, `calc()`.
- `white-space: normal` on a `<text>` wraps it to the width it has, and it grows downwards. Without it (or with `nowrap`) a text stays on one line in the window (the preview, being HTML, wraps unless it says `nowrap`). It is not read inside `@media`.
- Colors: `#rgb`, `#rrggbb`, `#rrggbbaa`, `transparent` or a system color. No other names, `rgb()` or `hsl()`.
- System colors follow light and dark by themselves, also while the app is open: `window` (the window background), `field` (white in light, dark in dark), `text`, `muted-text` and `line` (for a thin line: a `<view>` with `height: 1px; background: line`). A fixed color stays the same in both. With [`"darkMode": false`](../writing-an-app/) Windows and Linux always answer the light colors.

## Properties

| Property | Values | Applies to |
|---|---|---|
| `flex-direction` | `row`, `column` | window, view, step |
| `overflow` | `visible`, `scroll` (vertical; see [Views that scroll](../writing-an-app/#views-that-scroll)) | view |
| `gap` | px | window, view, step |
| `padding` | 1 to 4 px values (CSS order: top right bottom left) | window, view, step |
| `align-items` | `start`, `center`, `end`, `stretch` | window, view, step |
| `justify-content` | `start`, `center`, `end`, `space-between` | window, view, step |
| `width` | px or `auto` | window, view, text, button, select, progress, icon |
| `height` | px or `auto` | window, view, text, button, select, progress, icon |
| `flex` | a number (grow factor) | window, view, text, button, select, progress, icon |
| `background` | color | window, view, step |
| `border-radius` | px | window, view, step |
| `color` | color | text, icon (its `currentColor`), progress (on a progress bar: the fill; macOS keeps the system accent colour) |
| `font-size` | px | text, button |
| `font-weight` | `normal`, `bold`, `400`, `700` | text, button |
| `text-align` | `left`, `center`, `right` | text |

A property used on an element that does not support it is an error too. On the Mac, the window's `width` and `height` are its initial size; the window is resizable, and its minimum size is the size you set in CSS. Text color is not forced by default, so text follows the system appearance (light and dark).

## Targets: `@only` and `@except`

Rules can be limited to targets with `@only <targets> { ... }` and `@except <targets> { ... }`. They are resolved at build time, so a rule for another target is not in the app at all. Target names are the same as in TSX (`macos`, `linux`, `windows`, `web`, `android`, `ios`); `forge start` is `web`.

```css
button { width: 100px; }
@only macos linux { window { padding: 20px; } }
@except web { text { font-size: 15px; } }
```

Blocks cannot be nested inside each other. No targets or an unknown target is an error with `App.css:line:column`.

## Window size: `@media`

`@media` changes rules by the size of **the app window**, not the screen: the content area of the window on macOS and Linux, and the browser viewport in `forge start`. Conditions are `min-width`, `max-width`, `min-height` and `max-height` in `px`, joined by `and`; anything else (`or`, `em`, `orientation`, media types...) is an error with `App.css:line:column`.

```css
view { gap: 12px; padding: 20px; }
@media (min-width: 480px) { view { flex-direction: row; gap: 24px; } }
@media (max-width: 479px) and (min-height: 200px) { text { font-size: 13px; } }
```

How it is applied:

- Rules outside `@media` are the base. A rule inside `@media` overrides the base (and earlier `@media` rules) only while its condition holds, following the normal cascade (specificity first, then source order). The page and the native windows are updated whenever the window is resized.
- `@media` can hold `@only` or `@except` and the other way round, but not another `@media`.
- Allowed inside `@media`: `padding`, `gap`, `width`, `height`, `flex`, `color`, `background`, `border-radius`, `font-size`, `font-weight`, `text-align` and `flex-direction`. `justify-content`, `align-items` and `overflow` are errors there: they decide which native widgets are built, so they cannot follow the window size. Set them outside `@media`.
- The `window` element's own `width` and `height` cannot be set inside `@media`: they are the window size that `@media` measures.
- Native windows cannot be made smaller than the size set in CSS, so `max-width` conditions below that size never match. The measured height is that of the content area, without the title bar.
- In the preview, `@media` blocks are real CSS, so they follow the browser viewport (including a phone opened from the QR code).

## Example

```css
window   { width: 320px; height: 120px; padding: 20px; gap: 12px; align-items: start; }
.message { font-size: 15px; }
button   { width: 100px; }
```

## Errors

Every error is `file:line:column: message`:

```text
App.css:3:12: invalid value "12em" for "gap": expected px
App.css:5:1: unsupported selector "window button": combinators are not supported in v1
App.css:7:3: unknown property "margin" (supported: flex-direction, gap, padding, ...)
App.css:9:3: "color" is not supported on <view> in v1
```
