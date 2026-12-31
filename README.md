<p align="center"><img src="assets/forge-icon.svg" alt="forge icon" width="128"></p>

# forge

Tiny native apps from a web-like source: TSX for the markup, CSS for the look, TypeScript for the behavior.

```tsx
// App.tsx
import './App.css';

const message = state('Press the button');
function greet() { message.set('Hello, world!'); }

export const commands = { '--greet': { description: 'Print the greeting', run: greet } };

export default function App() {
  return (
    <window title="Hello, forge">
      <text class="message">{message}</text>
      <button onClick={greet}>Greet</button>
    </window>
  );
}
```

An app is `package.json` (name, version) + `App.tsx` + `App.css`. macOS is the default target (plus a CLI in the same binary); Linux (GTK 4, release candidate) and Windows (Win32, release candidate) are available with `--target linux` and `--target windows`;
web and mobile come later. Elements: `window`, `view`, `text`, `button`, `link`, `icon`, `select language`, `progress`, and several screens in one window with `steps` / `step` (`next`, `back`, `goTo`, `quit`). Per-target code: `<only macos linux>...</only>` and `<except web>...</except>` in TSX, `@only macos { ... }` and `@except web { ... }` in CSS (resolved at build time; `forge start` is the `web` target).

## Commands
```sh
forge build [--project <dir>] [--target macos|linux|windows] --out <dir>   # generate C++/Objective-C++ + CMake
forge start [--project <dir>] [--port 5170] [--local] [--token] [--qr] # live preview; open from your phone on the same network (q shows a QR), --token requires a secret token, --local keeps it on this machine
forge info  [--project <dir>] --field name|version
forge manifest --dir <dir> --tag <tag> --repo <owner/repo>  # latest.json for the auto-updater
```
Link `bin/forge` into a directory on your PATH to use `forge` anywhere. On Windows add the `bin` folder to your PATH instead: `bin\forge.cmd` runs it from PowerShell and cmd.

`forge start` serves the preview on your local network (a secret token in the URL is required) and prints the URLs and a QR code,
so you can open it on a phone on the same Wi-Fi. The preview is a normal full-page HTML document (the app root fills the page, the native window size is ignored; the CLI panel is below). In a terminal: `o` opens it in the browser, `q` shows the QR code (it is not printed on its own; `--qr` prints it at startup), `h` shows help, Ctrl+C quits.

## Icons

Import a `.svg` file and show it:

```tsx
import play from './play.svg';

<icon src={play} />
<button icon={play} onClick={start}>Start</button>
<button icon={play} />
```

The build reads the file and writes its paths into the app; the app has no SVG reader, and only apps that show an icon
carry the drawing code (Core Graphics on macOS, Cairo on Linux, Direct2D on Windows; the preview shows inline SVG).

- `<icon>` takes `width`, `height` (24px when neither is set) and `color` from CSS. A button's icon is 16px.
- `fill="currentColor"` and `stroke="currentColor"` follow the color of the text there; a button icon that only uses
  `currentColor` also follows the disabled state on macOS and Linux.
- Read: `g`, `path` (every command), `rect`, `circle`, `ellipse`, `polygon`, transforms, `fill-rule`, strokes (caps,
  joins, miter limit), opacities and linear gradients (including `gradientTransform`).
- Not read, and reported with `file:line:column`: text, images, filters, masks, clipping, radial gradients, dashes,
  CSS style sheets, DOCTYPE and entities, references to other files, a stroke under an uneven scale or skew, and
  `opacity` on a group with more than one paint.
- Shapes that share an edge (a ring around a disc) can show a light seam when drawn as vectors. Draw full shapes on top
  of each other instead.
- Right to left layouts do not mirror icons.

## Start and end

Layout follows the CSS logical properties, so that one style sheet serves languages written in either direction:
`text-align: start | end` (the default is `start`; `left` and `right` are physical), `padding-inline` and
`padding-block` (one or two values) and `padding-inline-start/end`, `padding-block-start/end`. The `padding`
shorthand with four values stays physical, as in CSS, and logical and physical declarations compete in one cascade.

## Right to left

An app with a language pack for a language written from right to left (`ar.po`, `he.po`, ...) follows the direction
of the language in use, also when it is changed in the Language menu: rows, start and end, logical padding, progress
bars and the menus mirror, in the preview and on macOS, Linux and Windows. `left`, `right` and the four values of
`padding` stay where they are, and icons and pictures are not flipped. Arguments inserted in a text (`%s`, `%d`) are
isolated, so that a number or a name in another script stays in its place. An app without such a pack carries none of
this code. The Windows setup window is mirrored too, but its own texts exist in English and Portuguese only.

## App icon

- `icon.svg` next to `App.tsx`: a classic `AppIcon.icns`, rendered by forge's own SVG rasterizer.
- `icon/` folder (`background.svg` and `foreground-1.svg`, `foreground-2.svg`, ... as flat square layers): a macOS 26 Liquid Glass icon (ignored on Linux, which uses `icon.svg`). `forge build` writes `AppIcon.icon/`; the generated CMake compiles it with Xcode 26's `actool` when it finds one at configure time and otherwise falls back to the classic icon (or none). Details in the Packaging docs. A proposal for the hello world app is in `assets/hello-world-icon/`.

## App options
`"forge": { "install": false }` in `package.json` builds a Windows `.exe` that is only the program, without the setup.
`"forge": { "darkMode": false }` leaves out the dark mode code: Windows and Linux are always light, and macOS follows the
system, which costs no code. Both features are on by default. Details in the Writing an app docs.

## How it works
`App.tsx` is transformed by a small dependency-free JSX transformer (loaded with Node module hooks), `App.css` by a CSS-subset parser.
Both become one IR (`forge start` renders it as HTML, `forge build` turns it into native code). Handlers run once at build time and
are recorded as effects, so the generated binary carries no JavaScript (hello is about 73 KB).
Optional C++ runtime libraries are copied into a build only when the app uses them; the first is `forge::remote`, a small blocking HTTP client with fixed security rules (see the Runtime libraries docs).

## Project rules
- No npm packages in the tooling or in the generated programs (only the docs site may use Astro later).
- Node 24 runs the `.ts` files directly, with no build step and no type checking. Tests use the built-in runner: `npm test`.
- TDD/BDD: every behavior starts as a Given/When/Then test that is seen failing before any code is written.

## License
MIT, with an exception for the apps you make: what forge puts into an app needs no notice, so the app can be open or closed (see [LICENSE](LICENSE)).
