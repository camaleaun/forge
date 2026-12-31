import { withMacProgram } from './macos-program.ts';
import { programFlagLines } from './program.ts';
import { withMacTray } from './macos-tray.ts';
import { hasNumbers, numberTables } from './numbers.ts';
import { choiceNumber, choiceNumbers, choiceTable, hasChoices, shows, tableFlags } from './choices.ts';
import type { Ir, Node, Shortcut } from '../ir/types.ts';
import { filesOf, schemesOf } from './opens.ts';
import { textOf } from '../ir/text.ts';
import { cppString, objcString } from './escape.ts';
import { hasRtlPack } from './i18n-options.ts';
import type { I18nGenOptions } from './i18n-options.ts';
import { AUTO, BUTTON_ICON_SIZE, TABLE_HEIGHT, TABLE_WIDTH, checkProgressSources, effective, languageChoices, layoutOf, macMenus, paddingMirrors, paddingSide, varies } from './layout.ts';
import type { LayoutNode, MenuEntry, MenuItem } from './layout.ts';
import { asSetupScreens, hasStepTitles, screenTitle, stepIds, withStepMembers } from './steps.ts';
import { endingWithMain, savedTexts, withWindowMembers } from './extra-windows.ts';
import { textExpr } from './text-cpp.ts';

const DEFAULT_WIDTH = 320;
const DEFAULT_HEIGHT = 120;
const INDENT = '    ';

type Axis = { horizontal: boolean };

// '#rrggbbaa' -> an sRGB NSColor expression.
const MAC_COLORS: Record<string, string> = { window: 'windowBackgroundColor', text: 'labelColor', 'muted-text': 'secondaryLabelColor', line: 'separatorColor' };
const isSystem = (color: string | undefined): boolean => color?.startsWith('system:') === true;

// A layer keeps the color it was given; this box asks for its system color again when the theme changes.
const SYSTEM_BOX = `@interface ForgeBox : NSStackView
@property(nonatomic, strong) NSColor* fill;
@end
@implementation ForgeBox
- (void)setFill:(NSColor*)fill {
  _fill = fill;
  [self setNeedsDisplay:YES];
}
- (BOOL)wantsUpdateLayer {
  return YES;
}
- (void)updateLayer {
  [[self layer] setBackgroundColor:[_fill CGColor]];
}
@end
`;
// macOS answers windowBackgroundColor and textBackgroundColor with one and the same color, so a band of `field`
// on the window would not be seen: it is given here as a gray, a step away from the window in light and in dark.
const MAC_SHADES: Record<string, string> = { field: 'forge_shade(0.95, 0.17)' };
const SHADE = `static NSColor* forge_shade(CGFloat light, CGFloat dark) {
  return [NSColor colorWithName:nil
                dynamicProvider:^NSColor*(NSAppearance* appearance) {
                  NSAppearanceName name = [appearance bestMatchFromAppearancesWithNames:@[ NSAppearanceNameAqua, NSAppearanceNameDarkAqua ]];
                  return [NSColor colorWithWhite:[name isEqualToString:NSAppearanceNameDarkAqua] ? dark : light alpha:1];
                }];
}
`;
// A button keeps 2 pt beside its words even without a border: a link lines up by its words, like the text around it.
const LINK_BOX = `@interface ForgeLink : NSButton
@end
@implementation ForgeLink
- (NSEdgeInsets)alignmentRectInsets {
  return NSEdgeInsetsMake(0, 2, 0, 2);
}
@end
`;
// A <radio row> is still a radio (its group, what a screen reader says); only its drawing changes: flat, without a
// circle, filled while picked. The arrows move among the rows of its choice. Each file of the program names its own.
const rowClasses = (name: string): string => {
  const [row, count] = [`ForgeRow_${name}`, `ForgeCount_${name}`];
  return `// The count of a row: a label that the row draws over, and measures again when its text changes.
@interface ${count} : NSTextField
@end
@implementation ${count}
- (void)setStringValue:(NSString*)value {
  [super setStringValue:value];
  [(NSButton*)[self superview] setTitle:[(NSButton*)[self superview] title]];  // measured and said again
}
- (NSView*)hitTest:(NSPoint)point {
  return nil;  // a click on it is a click on the row
}
@end

@interface ${row} : NSButton
@property(nonatomic, copy) NSImage* (^icon)(NSColor* color);
@property(nonatomic, strong) NSTextField* count;
@property(nonatomic, strong) NSColor* ink;
@property(nonatomic) int order;  // where it is in the source, for the arrows
@end
@implementation ${row}
- (BOOL)wantsUpdateLayer {
  return NO;
}
- (NSEdgeInsets)alignmentRectInsets {
  return NSEdgeInsetsMake(0, 0, 0, 0);
}
- (void)setTitle:(NSString*)title {
  [super setTitle:title];
  [self invalidateIntrinsicContentSize];
  [self setNeedsLayout:YES];
  [self setNeedsDisplay:YES];
  [self sayCount];
}
// A screen reader says the count with the title.
- (void)sayCount {
  [[self cell] setAccessibilityTitle:[[_count stringValue] length] == 0 ? [self title] : [NSString stringWithFormat:@"%@, %@", [self title], [_count stringValue]]];
}
- (void)setState:(NSControlStateValue)state {
  [super setState:state];
  [self setNeedsDisplay:YES];
}
- (void)setEnabled:(BOOL)enabled {
  [super setEnabled:enabled];
  [_count setAlphaValue:enabled ? 1 : 0.5];
  [self setNeedsDisplay:YES];
}
- (void)setUserInterfaceLayoutDirection:(NSUserInterfaceLayoutDirection)direction {
  [super setUserInterfaceLayoutDirection:direction];
  [self setNeedsLayout:YES];
  [self setNeedsDisplay:YES];
}
- (void)setCount:(NSTextField*)count {
  _count = count;
  [count setTranslatesAutoresizingMaskIntoConstraints:YES];
  [self addSubview:count];
  [self sayCount];
}
- (CGFloat)countWidth {
  return [[_count stringValue] length] == 0 ? 0 : ceil([[_count cell] cellSize].width);
}
- (NSSize)intrinsicContentSize {
  const NSSize text = [[self title] sizeWithAttributes:@{NSFontAttributeName : [self font]}];
  const CGFloat counted = [self countWidth];
  return NSMakeSize(8 + (_icon ? 22 : 0) + ceil(text.width) + (counted > 0 ? 6 + counted : 0) + 8, MAX(ceil(text.height), 16) + 8);
}
- (void)layout {
  [super layout];
  const NSSize size = [[_count cell] cellSize];
  const BOOL rtl = [self userInterfaceLayoutDirection] == NSUserInterfaceLayoutDirectionRightToLeft;
  [_count setFrame:NSMakeRect(rtl ? 8 : NSWidth([self bounds]) - 8 - ceil(size.width), floor((NSHeight([self bounds]) - size.height) / 2), ceil(size.width), size.height)];
}
- (void)setFrameSize:(NSSize)size {
  [super setFrameSize:size];
  [self setNeedsLayout:YES];
}
- (void)drawRect:(NSRect)dirty {
  const NSRect bounds = [self bounds];
  if ([self state] == NSControlStateValueOn) {
    [[NSColor separatorColor] setFill];
    [[NSBezierPath bezierPathWithRoundedRect:bounds xRadius:4 yRadius:4] fill];
  }
  const BOOL rtl = [self userInterfaceLayoutDirection] == NSUserInterfaceLayoutDirectionRightToLeft;
  const CGFloat alpha = [self isEnabled] ? 1 : 0.5;
  NSColor* ink = _ink ?: [NSColor labelColor];
  CGFloat start = 8;
  CGContextSaveGState([[NSGraphicsContext currentContext] CGContext]);
  if (_icon) {
    [_icon(ink) drawInRect:NSMakeRect(rtl ? NSWidth(bounds) - start - 16 : start, floor((NSHeight(bounds) - 16) / 2), 16, 16)
                  fromRect:NSZeroRect
                 operation:NSCompositingOperationSourceOver
                  fraction:alpha
            respectFlipped:YES
                     hints:nil];
    start += 22;
  }
  CGContextSetAlpha([[NSGraphicsContext currentContext] CGContext], alpha);  // the drawing above takes its own
  NSMutableParagraphStyle* style = [[NSMutableParagraphStyle alloc] init];
  [style setLineBreakMode:NSLineBreakByTruncatingTail];
  [style setBaseWritingDirection:rtl ? NSWritingDirectionRightToLeft : NSWritingDirectionLeftToRight];
  NSDictionary* attributes = @{NSFontAttributeName : [self font], NSForegroundColorAttributeName : ink, NSParagraphStyleAttributeName : style};
  const CGFloat height = ceil([[self title] sizeWithAttributes:attributes].height);
  const CGFloat counted = [self countWidth];
  const CGFloat width = MAX(NSWidth(bounds) - start - 8 - (counted > 0 ? 6 + counted : 0), 0);
  [[self title] drawInRect:NSMakeRect(rtl ? NSWidth(bounds) - start - width : start, floor((NSHeight(bounds) - height) / 2), width, height) withAttributes:attributes];
  CGContextRestoreGState([[NSGraphicsContext currentContext] CGContext]);
}
// The whole row takes the click: AppKit takes it only on the title of a radio.
- (void)mouseDown:(NSEvent*)event {
  if ([event modifierFlags] & NSEventModifierFlagControl) {  // a right click
    [self rightMouseDown:event];
    return;
  }
  if (![self isEnabled]) return;
  NSEvent* next = event;
  while ([next type] != NSEventTypeLeftMouseUp) next = [[self window] nextEventMatchingMask:NSEventMaskLeftMouseUp | NSEventMaskLeftMouseDragged];
  if (NSPointInRect([self convertPoint:[next locationInWindow] fromView:nil], [self bounds])) [self performClick:nil];
}
- (NSRect)focusRingMaskBounds {
  return [self bounds];
}
- (void)drawFocusRingMask {
  [[NSBezierPath bezierPathWithRoundedRect:[self bounds] xRadius:4 yRadius:4] fill];
}
// The rows of this choice that can be picked now.
- (void)collectRows:(NSView*)view into:(NSMutableArray<${row}*>*)rows {
  if ([view isKindOfClass:[${row} class]] && [(${row}*)view action] == [self action] && [(${row}*)view isEnabled] && ![view isHiddenOrHasHiddenAncestor]) [rows addObject:(${row}*)view];
  for (NSView* child in [view subviews]) [self collectRows:child into:rows];
}
- (void)keyDown:(NSEvent*)event {
  const BOOL rtl = [self userInterfaceLayoutDirection] == NSUserInterfaceLayoutDirectionRightToLeft;
  NSString* typed = [event charactersIgnoringModifiers];
  const unichar key = [typed length] > 0 ? [typed characterAtIndex:0] : 0;
  NSInteger step = 0;
  if (key == NSUpArrowFunctionKey || key == (rtl ? NSRightArrowFunctionKey : NSLeftArrowFunctionKey)) step = -1;
  if (key == NSDownArrowFunctionKey || key == (rtl ? NSLeftArrowFunctionKey : NSRightArrowFunctionKey)) step = 1;
  NSMutableArray<${row}*>* rows = [NSMutableArray array];
  if (step != 0) [self collectRows:[[self window] contentView] into:rows];
  [rows sortUsingComparator:^NSComparisonResult(${row}* a, ${row}* b) {
    return a.order < b.order ? NSOrderedAscending : NSOrderedDescending;
  }];
  const NSUInteger at = [rows indexOfObjectIdenticalTo:self];
  if (at == NSNotFound) {
    [super keyDown:event];
    return;
  }
  ${row}* next = rows[(at + rows.count + step) % rows.count];
  [[self window] makeFirstResponder:next];
  [next performClick:nil];
}
@end
`;
};
// <input lines>: the text view of a scroll view, which answers what a field is asked (its tag, its text, enabled) and
// tells of what is typed. Tab moves the focus, as in the other fields; Enter starts a new line.
const areaClass = (name: string): string => `@interface ForgeArea_${name} : NSTextView
@property(nonatomic) NSInteger tag;
@property(nonatomic, weak) id<NSControlTextEditingDelegate> typed;
@end
@implementation ForgeArea_${name}
@synthesize tag = _tag;
- (NSString*)stringValue {
  return [[self string] copy];
}
- (void)setStringValue:(NSString*)value {
  [self setString:value];
}
- (void)didChangeText {
  [super didChangeText];
  [_typed controlTextDidChange:[NSNotification notificationWithName:NSControlTextDidChangeNotification object:self]];
}
- (void)setEnabled:(BOOL)enabled {
  [self setEditable:enabled];
  [self setSelectable:enabled];
  [self setTextColor:enabled ? [NSColor textColor] : [NSColor disabledControlTextColor]];
}
- (void)insertTab:(id)sender {
  [[self window] selectNextKeyView:self];
}
- (void)insertBacktab:(id)sender {
  [[self window] selectPreviousKeyView:self];
}
// Escape is for the cancel button: a text view would offer to complete the word.
- (void)cancelOperation:(id)sender {
  [[self nextResponder] tryToPerform:@selector(cancelOperation:) with:sender];
}
@end
`;
// overflow: scroll: the content starts at the top, and what takes the focus is scrolled into sight.
const clipClass = (name: string): string => `@interface ForgeClip_${name} : NSClipView
@end
@implementation ForgeClip_${name}
- (BOOL)isFlipped {
  return YES;
}
// A hidden page leaves the window and comes back: it is watched only while it is in one.
- (void)viewWillMoveToWindow:(NSWindow*)window {
  [[self window] removeObserver:self forKeyPath:@"firstResponder"];
  [super viewWillMoveToWindow:window];
  [window addObserver:self forKeyPath:@"firstResponder" options:0 context:nullptr];
}
- (void)observeValueForKeyPath:(NSString*)path ofObject:(id)window change:(NSDictionary*)change context:(void*)context {
  if (![path isEqualToString:@"firstResponder"]) {
    [super observeValueForKeyPath:path ofObject:window change:change context:context];
    return;
  }
  NSView* focus = (NSView*)[(NSWindow*)window firstResponder];
  if (![focus isKindOfClass:[NSView class]] || ![focus isDescendantOf:[self documentView]]) return;
  // Of a field that is typed in, the whole field is shown: what has the focus is the text inside it.
  if ([focus isKindOfClass:[NSText class]]) focus = [(NSText*)focus isFieldEditor] ? [[focus superview] superview] : [focus enclosingScrollView];
  [[self documentView] scrollRectToVisible:[[self documentView] convertRect:[focus bounds] fromView:focus]];
}
@end
`;
// <table>: its rows are asked of `cellText`, one label for each; one row can be picked where there is a choice.
// (`cell` is taken: NSControl has one, and AppKit asks for it on a right click.)
const tableClass = (name: string): string => `@interface ForgeTable_${name} : NSTableView <NSTableViewDataSource, NSTableViewDelegate>
@property(nonatomic) NSInteger lines;
@property(nonatomic) BOOL picks;
@property(nonatomic, copy) NSString* (^cellText)(NSInteger at);
@property(nonatomic, copy) void (^picked)(NSInteger row);
@end
@implementation ForgeTable_${name}
- (NSTableColumn*)column:(CGFloat)width align:(NSTextAlignment)align {
  NSTableColumn* column = [[NSTableColumn alloc] initWithIdentifier:[NSString stringWithFormat:@"%ld", static_cast<long>([self numberOfColumns])]];
  [column setWidth:width];
  [column setResizingMask:NSTableColumnNoResizing];
  [[column headerCell] setAlignment:align];
  [self addTableColumn:column];
  return column;
}
- (NSInteger)numberOfRowsInTableView:(NSTableView*)table {
  return _lines;
}
- (NSView*)tableView:(NSTableView*)table viewForTableColumn:(NSTableColumn*)column row:(NSInteger)row {
  NSTextField* label = [table makeViewWithIdentifier:[column identifier] owner:nil];
  if (!label) {
    label = [NSTextField labelWithString:@""];
    [label setIdentifier:[column identifier]];
    [[label cell] setLineBreakMode:NSLineBreakByTruncatingTail];
  }
  [label setStringValue:_cellText(row * [table numberOfColumns] + [[column identifier] integerValue])];
  [label setAlignment:[[column headerCell] alignment]];
  if ([self font]) [label setFont:[self font]];
  return label;
}
// A click picks a row; one on the empty part leaves the selection as it is.
- (NSIndexSet*)tableView:(NSTableView*)table selectionIndexesForProposedSelection:(NSIndexSet*)proposed {
  if (!_picks) return [NSIndexSet indexSet];
  return [proposed count] > 0 ? proposed : [table selectedRowIndexes];
}
- (void)tableViewSelectionDidChange:(NSNotification*)notification {
  if (_picked) _picked([self selectedRow]);
}
// A right click picks the row before its menu shows.
- (NSMenu*)menuForEvent:(NSEvent*)event {
  const NSInteger row = [self rowAtPoint:[self convertPoint:[event locationInWindow] fromView:nil]];
  if (_picks && row >= 0) [self selectRowIndexes:[NSIndexSet indexSetWithIndex:static_cast<NSUInteger>(row)] byExtendingSelection:NO];
  return [super menuForEvent:event];
}
@end
`;
// What the tables with a selection start with, read again when their window is opened again.
const TABLES = `namespace {

std::vector<std::pair<NSTableView*, NSInteger>> g_tables;  // and the row each one starts with, -1 for none

[[maybe_unused]] void reset_tables() {
  for (const auto& made : g_tables) {
    if (made.second < 0) [made.first deselectAll:nil];
    else [made.first selectRowIndexes:[NSIndexSet indexSetWithIndex:static_cast<NSUInteger>(made.second)] byExtendingSelection:NO];
  }
}

}  // namespace

`;
// chooseFile() and chooseFolder(): the system's dialog, on the window of the button. What is picked goes into the
// state as if it had been typed.
const choosePath = (states: number, translated: boolean): string => `static void choose_path(NSWindow* window, BOOL folder, StateId state, NSArray<NSString*>* extensions) {
  NSOpenPanel* panel = [NSOpenPanel openPanel];
  [panel setCanChooseFiles:!folder];
  [panel setCanChooseDirectories:folder];
  [panel setCanCreateDirectories:folder];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  if (extensions) [panel setAllowedFileTypes:extensions];  // the types by extension need no other framework
#pragma clang diagnostic pop
  [panel beginSheetModalForWindow:window completionHandler:^(NSModalResponse response) {
    if (response != NSModalResponseOK) return;
${translated ? `    static std::string chosen[${states}];  // a Text points at what was picked
    std::string& path = chosen[static_cast<int>(state)];
    path = [[[panel URL] path] UTF8String];
    g_surface.set_state(state, Text(path.c_str()));` : '    g_surface.set_state(state, [[[panel URL] path] UTF8String]);'}
  }];
}
`;
// A shortcut without Command (Delete, Insert) is typing while a field has the focus. F keys are never typing.
const menuBarClass = (name: string): string => `@interface ForgeMenuBar_${name} : NSMenu
@end
@implementation ForgeMenuBar_${name}
- (BOOL)performKeyEquivalent:(NSEvent*)event {
  NSString* typed = [event charactersIgnoringModifiers];
  const unichar key = [typed length] > 0 ? [typed characterAtIndex:0] : 0;
  NSResponder* focus = [([event window] ?: [NSApp keyWindow]) firstResponder];
  const BOOL typing = [focus isKindOfClass:[NSText class]] && [(NSText*)focus isEditable];
  if (typing && !([event modifierFlags] & NSEventModifierFlagCommand) && !(key >= NSF1FunctionKey && key <= NSF12FunctionKey)) return NO;
  return [super performKeyEquivalent:event];
}
@end
`;
// The menu key of a PC keyboard (kVK_ContextualMenu) opens the menu of what has the focus, or of what holds it.
const MENU_KEY = `[NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown
                                      handler:^NSEvent*(NSEvent* event) {
  NSResponder* focus = [window firstResponder];
  if ([event window] != window || [event keyCode] != 110 || ![focus isKindOfClass:[NSView class]] || [focus isKindOfClass:[NSText class]]) return event;
  for (NSView* view = (NSView*)focus; view; view = [view superview]) {
    if ([view isKindOfClass:[NSPopUpButton class]] || ![view menu]) continue;
    [[view menu] popUpMenuPositioningItem:nil atLocation:NSMakePoint(0, [view isFlipped] ? NSHeight([view bounds]) : 0) inView:view];
    return nil;
  }
  return event;
}];`;
// The mark of a value of a choice in a menu: round, not the check of a state that is on or off.
const DOT = `NSImage* forge_dot() {
  NSImage* dot = [NSImage imageWithSize:NSMakeSize(8, 8)
                                flipped:NO
                         drawingHandler:^BOOL(NSRect rect) {
                           [[NSBezierPath bezierPathWithOvalInRect:NSInsetRect(rect, 1, 1)] fill];
                           return YES;
                         }];
  [dot setTemplate:YES];
  return dot;
}

`;

// What a menu item is pressed with. Ctrl is Command; Delete is the key with that name on a Mac (backspace).
function keyEquivalent(shortcut: Shortcut): string {
  const { key } = shortcut;
  const special: Record<string, string> = { Delete: '@"\\b"', Enter: '@"\\r"', Insert: '[NSString stringWithFormat:@"%C", (unichar)NSInsertFunctionKey]' };
  if (/^F\d+$/.test(key)) return `[NSString stringWithFormat:@"%C", (unichar)(NSF${key.slice(1)}FunctionKey)]`;
  return special[key] ?? `@"${key.toLowerCase()}"`;
}
function modifiers(shortcut: Shortcut): string {
  const names = [shortcut.ctrl && 'Command', shortcut.alt && 'Option', shortcut.shift && 'Shift'].filter(Boolean);
  return names.map((name) => `NSEventModifierFlag${name}`).join(' | ') || '0';
}
// Some shortcut could be typed in a field: one without Ctrl that is not an F key.
const typable = (entries: MenuEntry[]): boolean =>
  entries.some((entry) => (entry.kind === 'menu' ? typable(entry.items) : entry.kind === 'item' && entry.shortcut !== undefined && !entry.shortcut.ctrl && !/^F\d+$/.test(entry.shortcut.key)));

// The view that stands for a node in its parent: a <group> is in its box, a view that scrolls in its scroll view.
const outer = (node: LayoutNode): string => `${node.role === 'group' ? 'box' : node.scroll ? 'scroll' : 'w'}_${node.id}`;

const systemBackground = (node: LayoutNode): boolean => isSystem(node.paint.background) || (node.variants ?? []).some((variant) => isSystem(variant.set.background));

function colorExpr(hex: string): string {
  if (isSystem(hex)) return MAC_SHADES[hex.slice(7)] ?? `[NSColor ${MAC_COLORS[hex.slice(7)]}]`;
  const channel = (offset: number) => Number((parseInt(hex.slice(offset, offset + 2), 16) / 255).toFixed(4));
  const [r, g, b, a] = [1, 3, 5, 7].map(channel);
  return `[NSColor colorWithSRGBRed:${r} green:${g} blue:${b} alpha:${a}]`;
}

function orientation(axis: Axis): string {
  return axis.horizontal ? 'Horizontal' : 'Vertical';
}

function alignmentFor(align: LayoutNode['align'], horizontal: boolean): string {
  const names = horizontal
    ? { start: 'Top', center: 'CenterY', end: 'Bottom', stretch: 'Top' }
    : { start: 'Leading', center: 'CenterX', end: 'Trailing', stretch: 'Leading' };
  return `NSLayoutAttribute${names[align]}`;
}

function alignment(node: LayoutNode): string {
  return alignmentFor(node.align, node.horizontal);
}

// text-align of a left-to-right window; `start` is where the script starts.
const TEXT_ALIGNMENT: Record<string, string> = { start: 'Natural', center: 'Center', end: 'Right', left: 'Left', right: 'Right' };
const alignmentName = (align: string | undefined): string => `NSTextAlignment${TEXT_ALIGNMENT[align ?? 'start']}`;
// In an app with a right-to-left language start and end are physical sides chosen at run time.
const MIRRORED_ALIGNMENT: Record<string, string> = { start: '(rtl ? NSTextAlignmentRight : NSTextAlignmentLeft)', end: '(rtl ? NSTextAlignmentLeft : NSTextAlignmentRight)' };
const mirroredAlignment = (align: string | undefined): string => MIRRORED_ALIGNMENT[align ?? 'start'] ?? alignmentName(align);

const bool = (value: boolean): string => (value ? 'YES' : 'NO');

function gravity(node: LayoutNode): string {
  const names = node.horizontal
    ? { start: 'Leading', center: 'Center', end: 'Trailing' }
    : { start: 'Top', center: 'Center', end: 'Bottom' };
  return `NSStackViewGravity${names[node.justify === 'space-between' ? 'start' : node.justify]}`;
}

function distribution(node: LayoutNode): 'Fill' | 'EqualSpacing' | 'GravityAreas' {
  if (node.children.some((child) => child.grow)) return 'Fill';
  return node.justify === 'space-between' ? 'EqualSpacing' : 'GravityAreas';
}

function sizeConstraints(node: LayoutNode, v: string): string[] {
  const lines: string[] = [];
  if (node.width !== undefined) lines.push(`[[[${v} widthAnchor] constraintEqualToConstant:${node.width}] setActive:YES];`);
  if (node.height !== undefined) lines.push(`[[[${v} heightAnchor] constraintEqualToConstant:${node.height}] setActive:YES];`);
  return lines;
}

// Above what every stack and text of a window pulls with (250) and the natural size of a table, below what resizes it.
const FIRM = 300;

// Something in `parent` grows and has content, which pulls to be small like any other.
function hasFullGrower(parent: LayoutNode): boolean {
  return parent.children.some((child) => (child.grow || varies(child, 'grow')) && (child.children.length > 0 || child.table !== undefined));
}

function descendants(node: LayoutNode): LayoutNode[] {
  return node.children.flatMap((child) => [child, ...descendants(child)]);
}

function hasLanguageSelect(node: Node): boolean {
  return (node.select !== undefined && 'language' in node.select) || node.children.some(hasLanguageSelect);
}

const hasInput = (node: Node): boolean => node.kind === 'input' || node.children.some(hasInput);
// What the menus of the app are pressed with, as editMenu() names it: Ctrl with a letter, alone or with Shift.
const shortcutsOf = (entries: MenuEntry[]): Set<string> =>
  new Set(entries.flatMap((entry) => {
    if (entry.kind === 'menu') return [...shortcutsOf(entry.items)];
    const shortcut = entry.kind === 'item' ? entry.shortcut : undefined;
    return shortcut?.ctrl && !shortcut.alt ? [`${shortcut.shift ? 'shift+' : ''}${shortcut.key.toLowerCase()}`] : [];
  }));

const hasLists = (node: Node): boolean => (node.select !== undefined && 'group' in node.select) || node.children.some(hasLists);

// Where a flag is in g_flags.
const flagIndex = (ir: Ir, id: string): number => ir.flags!.findIndex((flag) => flag.id === id);

class Emitter {
  readonly ir: Ir;
  stepsSeen = 0;
  // The views that hold() holds, and the direction: "ID true" for the width.
  firm = new Set<string>();
  // What the classes of the <radio row>s of this file are named after: the first one, which no other file has.
  rowsName: string | undefined;
  rows = 0;
  readonly lines: string[] = [];
  // The classes this file needs for its menus, fields of several lines and views that scroll.
  readonly classes = new Map<string, string>();
  // The application menu of the menu bar (none: only Quit) and the menus of the app after it.
  application: string[] | undefined;
  readonly menuLines: string[] = [];
  menuBarClass = 'NSMenu';
  menuKey = false;
  // What the buttons without a handler do, by their tag: chooseFile() and chooseFolder().
  readonly chooses = new Map<number, string>();
  // The Edit menu of an app with fields: without it Command+C, V, X, A and Z do nothing in them.
  typing = false;
  // The body of the block that applies @media variants for a window of w by h (see apply()).
  readonly variantLines: string[] = [];
  // Right-to-left only: what mirrors the window, the end of the same block (see runtime/rtl_macos.hpp).
  readonly mirrorLines: string[] = [];
  readonly rtl: boolean;
  buttonHandlers: (string | undefined)[] = [];
  windowSize: [number, number] = [DEFAULT_WIDTH, DEFAULT_HEIGHT];  // the root CSS size: a step without a side of its own uses it

  readonly i18n: I18nGenOptions | undefined;

  constructor(ir: Ir, i18n?: I18nGenOptions) {
    this.ir = ir;
    this.i18n = i18n;
    this.rtl = hasRtlPack(i18n);
  }

  mirror(...lines: string[]): void {
    if (this.rtl) this.mirrorLines.push(...lines.map((line) => `${INDENT}  ${line}`));
  }

  // A class of this file is named after the first node that needs it, which no other file has.
  classFor(kind: 'ForgeArea' | 'ForgeClip' | 'ForgeTable', id: string, source: (name: string) => string): string {
    const made = [...this.classes.keys()].find((name) => name.startsWith(`${kind}_`));
    if (made) return made;
    this.classes.set(`${kind}_${id}`, source(id));
    return `${kind}_${id}`;
  }

  title(kind: 'Menu' | 'MenuItem', object: string, text: MenuItem['text'], out: string[]): void {
    out.push(this.i18n && text.kind !== 'literal' ? `g_surface.bind_text(Kind::${kind}, ${object}, ${textExpr(this.ir, text)});` : `[${object} setTitle:${objcString(textOf(text))}];`);
  }

  item(item: MenuItem, menu: string, out: string[]): void {
    const v = `mi_${item.id}`;
    const flag = item.checked === undefined ? undefined : flagIndex(this.ir, item.checked);
    let action = 'nil';
    let tag = flag;
    if (flag !== undefined) action = `@selector(${item.radio ? `choose${choiceNumber(this.ir, flag)}` : 'mark'}:)`;
    else if (item.role === 'show') action = '@selector(showMain:)';
    else if (item.handler !== undefined) {
      // A click in the tray leaves the app behind the others: a window opened from there comes to the front.
      const front = this.inTray && this.ir.handlers.find((handler) => handler.id === item.handler)?.effects.some((effect) => effect.op === 'window');
      action = front ? '@selector(invokeFront:)' : '@selector(invoke:)';
      tag = this.buttonHandlers.push(item.handler) - 1;
    }
    const key = item.shortcut ? keyEquivalent(item.shortcut) : '@""';
    out.push(`NSMenuItem* ${v} = [${menu} addItemWithTitle:@"" action:${action} keyEquivalent:${key}];`);
    this.title('MenuItem', v, item.text, out);
    if (item.shortcut) out.push(`[${v} setKeyEquivalentModifierMask:${modifiers(item.shortcut)}];`);
    if (action !== 'nil') out.push(...(tag === undefined ? [] : [`[${v} setTag:${tag}];`]), `[${v} setTarget:target];`);
    if (flag !== undefined) {
      if (item.radio) out.push(`[${v} setOnStateImage:forge_dot()];`);
      out.push(`g_marks.push_back({${v}, ${flag}});`);
    }
    if (item.enabledBy !== undefined) out.push(`g_greyed.push_back({${v}, ${flagIndex(this.ir, item.enabledBy)}});`);
  }

  // The entries of the NSMenu `menu`, which does not enable its items by itself.
  entries(entries: MenuEntry[], menu: string, out: string[]): void {
    for (const entry of entries) {
      if (entry.kind === 'separator') out.push(`[${menu} addItem:[NSMenuItem separatorItem]];`);
      else if (entry.kind === 'item') this.item(entry, menu, out);
      else {
        const [made, holder] = [`menu_${entry.id}`, `holder_${entry.id}`];
        out.push(`NSMenu* ${made} = [[NSMenu alloc] init];`, `[${made} setAutoenablesItems:NO];`, `NSMenuItem* ${holder} = [${menu} addItemWithTitle:@"" action:nil keyEquivalent:@""];`, `[${holder} setSubmenu:${made}];`);
        this.title('Menu', made, entry.title, out);
        this.title('MenuItem', holder, entry.title, out);
        this.entries(entry.items, made, out);
      }
    }
  }

  // <menubar>: About, Preferences and Quit go to the application menu, the other menus after it. `quit` is forge's own
  // Quit, for an app that does not give one.
  menubar(node: LayoutNode, quit: string[]): void {
    const { application, menus } = macMenus(node.menubar ?? []);
    const groups = [application.about, application.preferences, application.quit].map((item, i) => {
      const out: string[] = [];
      if (item) this.item(item, 'appMenu', out);
      else if (i === 2) out.push(...quit);
      return out;
    });
    this.application = ['[appMenu setAutoenablesItems:NO];', ...groups.filter((group) => group.length > 0).flatMap((group, i) => (i === 0 ? group : ['[appMenu addItem:[NSMenuItem separatorItem]];', ...group]))];
    // Edit goes after the first menu, as on a Mac.
    this.entries(menus.slice(0, 1), 'menubar', this.menuLines);
    if (this.typing) this.editMenu(shortcutsOf(node.menubar ?? []));
    this.entries(menus.slice(1), 'menubar', this.menuLines);
    if (typable(node.menubar ?? [])) {
      this.menuBarClass = `ForgeMenuBar_${node.id}`;
      this.classes.set(this.menuBarClass, menuBarClass(node.id));
    }
  }

  // The system's editing commands go to what has the focus. A shortcut the app's menus have stays theirs.
  editMenu(taken: Set<string>): void {
    const out = this.menuLines;
    out.push('NSMenu* editMenu = [[NSMenu alloc] initWithTitle:@""];', 'NSMenuItem* editItem = [menubar addItemWithTitle:@"" action:nil keyEquivalent:@""];', '[editItem setSubmenu:editMenu];');
    this.title('Menu', 'editMenu', this.phrase('Edit'), out);
    this.title('MenuItem', 'editItem', this.phrase('Edit'), out);
    const commands = [['Undo', 'undo', 'z'], ['Redo', 'redo', 'Z'], [], ['Cut', 'cut', 'x'], ['Copy', 'copy', 'c'], ['Paste', 'paste', 'v'], ['Select All', 'selectAll', 'a']];
    for (const [words, selector, key] of commands) {
      if (words === undefined) {
        out.push('[editMenu addItem:[NSMenuItem separatorItem]];');
        continue;
      }
      const used = taken.has(`${key === 'Z' ? 'shift+' : ''}${key!.toLowerCase()}`);
      const item = `edit_${selector}`;
      out.push(`NSMenuItem* ${item} = [editMenu addItemWithTitle:@"" action:@selector(${selector}:) keyEquivalent:@"${used ? '' : key}"];`);
      this.title('MenuItem', item, this.phrase(words), out);
    }
  }

  // A word of forge itself. In English: no pack carries it.
  phrase(words: string): MenuItem['text'] {
    return { kind: 'literal', value: words };
  }

  // contextMenu={…}: AppKit looks for it from the view clicked up, so the innermost wins.
  contextMenu(node: LayoutNode): void {
    const menu = `context_${node.id}`;
    const out = [`NSMenu* ${menu} = [[NSMenu alloc] init];`, `[${menu} setAutoenablesItems:NO];`];
    this.entries(node.contextMenu!, menu, out);
    this.emit(...out, `[${node.table ? `table_${node.id}` : outer(node)} setMenu:${menu}];`);
    this.mirror(`forge_rtl::menu(${menu}, rtl);`);
    if (!this.menuKey) this.emit(...MENU_KEY.split('\n'));
    this.menuKey = true;
  }

  // <tray>: the status item of the window, with a menu of its own.
  inTray = false;
  tray(tray: NonNullable<LayoutNode['tray']>): void {
    const out = ['NSMenu* trayMenu = [[NSMenu alloc] init];', '[trayMenu setAutoenablesItems:NO];'];
    this.inTray = true;
    this.entries(tray.entries, 'trayMenu', out);
    this.inTray = false;
    const { closeToTray } = tray;
    const keeps = closeToTray === undefined ? 'NO' : closeToTray === true ? 'YES' : `g_flags[${flagIndex(this.ir, closeToTray)}]`;
    this.emit(...out, `forge_tray::add(window, trayMenu, ${objcString(this.ir.app.displayName ?? this.ir.app.name)}, ^BOOL { return ${keeps}; });`);
    this.mirror('forge_rtl::menu(trayMenu, rtl);');
  }

  emit(...lines: string[]): void {
    for (const line of lines) this.lines.push(line === '' ? '' : INDENT + line);
  }

  initialText(stateId: string): string {
    const initial = this.ir.states.find((state) => state.id === stateId)?.initial;
    return initial ? textOf(initial) : '';
  }

  // Emits `text` or `button` content: the initial value, plus a binding when it follows a state.
  content(node: LayoutNode, v: string, isButton: boolean): void {
    const setter = isButton ? 'setTitle' : 'setStringValue';
    const content = node.content;
    if (this.i18n && content && content.kind !== 'literal') {
      const kind = isButton ? 'Button' : 'Label';
      if (content.kind === 'state') this.emit(`g_surface.bind_state(Kind::${kind}, ${v}, StateId::${content.state});`);
      else this.emit(`g_surface.bind_text(Kind::${kind}, ${v}, ${textExpr(this.ir, content)});`);
      return;
    }
    if (content?.kind === 'state') {
      this.emit(`[${v} ${setter}:${objcString(this.initialText(content.state))}];`);
      this.emit(`g_surface.bind(StateId::${content.state}, ${v}, ${isButton});`);
    } else {
      this.emit(`[${v} ${setter}:${objcString(content ? textOf(content) : '')}];`);
    }
  }

  font(node: LayoutNode, v: string): void {
    const { fontSize, fontWeight: weight } = node.paint;
    if (fontSize === undefined && weight === undefined) return;
    const pointSize = fontSize === undefined ? '[NSFont systemFontSize]' : String(fontSize);
    const fontWeight = weight === 700 ? 'NSFontWeightBold' : 'NSFontWeightRegular';
    this.emit(`[${v} setFont:[NSFont systemFontOfSize:${pointSize} weight:${fontWeight}]];`);
  }

  // Lines of the variants block: they run on every window size change.
  vary(...lines: string[]): void {
    for (const line of lines) this.variantLines.push(line === '' ? '' : `${INDENT}  ${line}`);
  }

  // The expression of the effective width or height (AUTO when none) at the current window size.
  size(node: LayoutNode, key: 'width' | 'height'): string {
    return effective(node, key, String(node[key] ?? AUTO), String);
  }

  // The expression of the parent's direction at the current window size.
  horizontalOf(parent: LayoutNode): string {
    return varies(parent, 'horizontal') ? `hz_${parent.id}` : bool(parent.horizontal);
  }

  // A child whose size, growth or stretching follows the window: its constraints are built here and set by apply().
  followsWindow(node: LayoutNode, parent: LayoutNode): boolean {
    return varies(parent, 'horizontal') || varies(node, 'width') || varies(node, 'height') || varies(node, 'grow') || (parent.align === 'stretch' && (varies(parent, 'padding') || (this.rtl && paddingMirrors(parent))));
  }

  // Beside what grows, a view holds its own size harder than the content of the other pulls; so does what is in it, up
  // to a fixed size. Otherwise the free space goes to either, and it changes sides with what is shown.
  hold(node: LayoutNode, v: string, parent: LayoutNode): void {
    if (node.scroll || varies(node, 'grow') || varies(parent, 'horizontal')) return;
    for (const horizontal of [true, false]) {
      if (node[horizontal ? 'width' : 'height'] !== undefined || (node.grow && parent.horizontal === horizontal)) continue;
      const side = `${horizontal}`;
      if (!(parent.horizontal === horizontal && hasFullGrower(parent)) && !this.firm.has(`${parent.id} ${side}`)) continue;
      this.firm.add(`${node.id} ${side}`);
      const axis = `forOrientation:NSLayoutConstraintOrientation${orientation({ horizontal })}`;
      if (node.kind === 'box') this.emit(`[w_${node.id} setHuggingPriority:${FIRM} ${axis}];`);
      else if (horizontal && !node.table && node.kind !== 'input') this.emit(`[${v} setContentHuggingPriority:${FIRM} ${axis}];`);
    }
  }

  attachVariants(node: LayoutNode, v: string, parent: LayoutNode, p: string): void {
    const id = node.id;
    for (const key of ['width', 'height'] as const) {
      if (varies(node, key)) this.emit(`NSLayoutConstraint* c${key[0]}_${id} = [[${v} ${key}Anchor] constraintEqualToConstant:0];`, `[c${key[0]}_${id} setActive:NO];`);
      else if (node[key] !== undefined) this.emit(`[[[${v} ${key}Anchor] constraintEqualToConstant:${node[key]}] setActive:YES];`);
    }
    const stretch = parent.align === 'stretch';
    if (stretch) {
      for (const key of ['width', 'height'] as const) this.emit(`NSLayoutConstraint* s${key[0]}_${id} = [[${v} ${key}Anchor] constraintEqualToAnchor:[${p} ${key}Anchor]];`, `[s${key[0]}_${id} setActive:NO];`);
    }
    const hz = this.horizontalOf(parent);
    const sum = (a: number, b: number) => `(${[a, b].map((i) => paddingSide(parent, i, this.rtl)).join(' + ')})`;
    this.vary('{');
    for (const key of ['width', 'height'] as const) {
      if (stretch || varies(node, key)) this.vary(`  const CGFloat ${key} = ${this.size(node, key)};`);
    }
    for (const key of ['width', 'height'] as const) {
      if (varies(node, key)) this.vary(`  [c${key[0]}_${id} setActive:${key} >= 0];`, `  if (${key} >= 0) [c${key[0]}_${id} setConstant:${key}];`);
    }
    if (stretch) {
      this.vary(`  [sh_${id} setActive:${hz} && height < 0];`, `  [sh_${id} setConstant:-${sum(0, 2)}];`);
      this.vary(`  [sw_${id} setActive:!${hz} && width < 0];`, `  [sw_${id} setConstant:-${sum(1, 3)}];`);
    }
    this.vary(
      `  const BOOL grow = ${effective(node, 'grow', bool(node.grow), bool)};`,
      `  [${v} setContentHuggingPriority:(grow && ${hz}) ? 1 : 250 forOrientation:NSLayoutConstraintOrientationHorizontal];`,
      `  [${v} setContentHuggingPriority:(grow && !${hz}) ? 1 : 250 forOrientation:NSLayoutConstraintOrientationVertical];`,
      '}',
    );
  }

  // Applies what varies on a box: direction, gap, padding, background, radius and whether a child grows.
  boxVariants(node: LayoutNode, v: string): void {
    const id = node.id;
    if (varies(node, 'horizontal')) {
      this.vary(
        `const BOOL hz_${id} = ${effective(node, 'horizontal', bool(node.horizontal), bool)};`,
        `[${v} setOrientation:hz_${id} ? NSUserInterfaceLayoutOrientationHorizontal : NSUserInterfaceLayoutOrientationVertical];`,
        `[${v} setAlignment:hz_${id} ? ${alignmentFor(node.align, true)} : ${alignmentFor(node.align, false)}];`,
      );
    }
    if (varies(node, 'gap')) this.vary(`[${v} setSpacing:${effective(node, 'gap', String(node.gap), String)}];`);
    if (varies(node, 'padding') && !this.rtl) {
      const side = (i: number) => paddingSide(node, i);
      this.vary(`[${v} setEdgeInsets:NSEdgeInsetsMake(${side(0)}, ${side(3)}, ${side(2)}, ${side(1)})];`);
    }
    if (varies(node, 'background')) {
      const base = node.paint.background === undefined ? '[NSColor clearColor]' : colorExpr(node.paint.background);
      this.vary(systemBackground(node)
        ? `[(ForgeBox*)${v} setFill:${effective(node, 'background', base, colorExpr)}];`
        : `[[${v} layer] setBackgroundColor:[${effective(node, 'background', base, colorExpr)} CGColor]];`);
    }
    if (varies(node, 'radius')) this.vary(`[[${v} layer] setCornerRadius:${effective(node, 'radius', String(node.paint.radius ?? 0), String)}];`);
    if (node.children.some((child) => varies(child, 'grow'))) {
      const anyGrow = node.children.map((child) => effective(child, 'grow', bool(child.grow), bool)).join(' || ');
      const idle = node.justify === 'space-between' ? 'EqualSpacing' : 'GravityAreas';
      this.vary(`[${v} setDistribution:(${anyGrow}) ? NSStackViewDistributionFill : NSStackViewDistribution${idle}];`);
    }
  }

  // Text, buttons and pop-ups: font and (for text) colour and alignment follow the window size.
  textVariants(node: LayoutNode, v: string): void {
    if (varies(node, 'fontSize') || varies(node, 'fontWeight')) {
      const size = effective(node, 'fontSize', node.paint.fontSize === undefined ? '[NSFont systemFontSize]' : String(node.paint.fontSize), String);
      const weight = effective(node, 'fontWeight', String(node.paint.fontWeight ?? 400), String);
      this.vary(`[${v} setFont:[NSFont systemFontOfSize:${size} weight:(${weight} == 700 ? NSFontWeightBold : NSFontWeightRegular)]];`);
    }
    if (node.kind !== 'text') return;
    if (varies(node, 'color')) {
      const base = node.paint.color === undefined ? '[NSColor labelColor]' : colorExpr(node.paint.color);
      this.vary(`[${v} setTextColor:${effective(node, 'color', base, colorExpr)}];`);
    }
    if (varies(node, 'textAlign') && !this.rtl) {
      this.vary(`[${v} setAlignment:${effective(node, 'textAlign', alignmentName(node.paint.textAlign), alignmentName)}];`);
    }
  }

  // Adds `node` to `parent`, then emits the constraints that need the shared hierarchy.
  attach(node: LayoutNode, v: string, parent: LayoutNode, p: string): void {
    const axis = { horizontal: parent.horizontal };
    if (node.visibleBy !== undefined) this.emit(`g_visible.push_back({${v}, ${flagIndex(this.ir, node.visibleBy)}});`);
    if (distribution(parent) === 'GravityAreas') this.emit(`[${p} addView:${v} inGravity:${gravity(parent)}];`);
    else this.emit(`[${p} addArrangedSubview:${v}];`);
    const side = (i: number) => paddingSide(parent, i, this.rtl);
    this.mirror(`forge_rtl::pin(${p}, ${v}, ${{ start: 0, center: 1, end: 2, stretch: 0 }[parent.align]}, ${side(1)}, ${side(3)}, rtl);`);
    // NSStackView leaves the right inset of a column out when it aligns at the center or the end: pin the child.
    // (A right-to-left app pins every child, above.)
    if (!this.rtl && !parent.horizontal && !varies(parent, 'horizontal') && (parent.align === 'center' || parent.align === 'end') && parent.padding[1] !== parent.padding[3]) {
      const [right, left] = [parent.padding[1], parent.padding[3]];
      this.emit(parent.align === 'end'
        ? `[[[${v} trailingAnchor] constraintEqualToAnchor:[${p} trailingAnchor] constant:${-right}] setActive:YES];`
        : `[[[${v} centerXAnchor] constraintEqualToAnchor:[${p} centerXAnchor] constant:${(left - right) / 2}] setActive:YES];`);
    }

    this.hold(node, v, parent);
    if (this.followsWindow(node, parent)) {
      this.attachVariants(node, v, parent, p);
      return;
    }
    for (const line of sizeConstraints(node, v)) this.emit(line);
    if (node.stretchInset !== undefined) {
      const crossSize = axis.horizontal ? 'height' : 'width';
      const constant = node.stretchInset > 0 ? ` constant:-${node.stretchInset}` : '';
      this.emit(`[[[${v} ${crossSize}Anchor] constraintEqualToAnchor:[${p} ${crossSize}Anchor]${constant}] setActive:YES];`);
    }
    if (node.grow) {
      this.emit(`[${v} setContentHuggingPriority:1 forOrientation:NSLayoutConstraintOrientation${orientation(axis)}];`);
      // A stack view has no content of its own: what holds it tight is its hugging.
      if (node.kind === 'box' && v.startsWith('w_')) this.emit(`[${v} setHuggingPriority:1 forOrientation:NSLayoutConstraintOrientation${orientation(axis)}];`);
    }
  }

  container(node: LayoutNode, parent: LayoutNode | undefined): void {
    const v = `w_${node.id}`;
    const axis = { horizontal: node.horizontal };
    const { padding } = node;
    this.emit(`NSStackView* ${v} = [[${systemBackground(node) ? 'ForgeBox' : 'NSStackView'} alloc] init];`);
    this.emit(`[${v} setTranslatesAutoresizingMaskIntoConstraints:NO];`);
    this.emit(`[${v} setOrientation:NSUserInterfaceLayoutOrientation${orientation(axis)}];`);
    this.emit(`[${v} setSpacing:${node.gap}];`);
    this.emit(`[${v} setEdgeInsets:NSEdgeInsetsMake(${padding[0]}, ${padding[3]}, ${padding[2]}, ${padding[1]})];`);
    this.emit(`[${v} setAlignment:${alignment(node)}];`);
    this.emit(`[${v} setDistribution:NSStackViewDistribution${distribution(node)}];`);
    const { background, radius } = node.paint;
    if (background !== undefined || radius !== undefined || varies(node, 'background') || varies(node, 'radius')) {
      this.emit(`[${v} setWantsLayer:YES];`);
      if (background !== undefined) this.emit(systemBackground(node) ? `[(ForgeBox*)${v} setFill:${colorExpr(background)}];` : `[[${v} layer] setBackgroundColor:[${colorExpr(background)} CGColor]];`);
      if (radius !== undefined) this.emit(`[[${v} layer] setCornerRadius:${radius}];`);
      if (radius !== undefined || varies(node, 'radius')) this.emit(`[[${v} layer] setMasksToBounds:YES];`);
    }
    this.boxVariants(node, v);
    this.mirror(`forge_rtl::box(${v}, ${[0, 1, 2, 3].map((i) => paddingSide(node, i, this.rtl)).join(', ')}, rtl);`);
    if (parent === undefined) {
      this.emit(
        `[content addSubview:${v}];`,
        '[NSLayoutConstraint activateConstraints:@[',
        ...['top', 'leading', 'bottom', 'trailing'].map(
          (side) => `  [[${v} ${side}Anchor] constraintEqualToAnchor:[content ${side}Anchor]],`,
        ),
        ']];',
      );
    } else if (node.role === 'group') {
      this.frame(node, v, parent);
    } else if (node.scroll) {
      this.scrolled(node, v, parent);
    } else {
      this.attach(node, v, parent, `w_${parent.id}`);
    }
    for (const child of node.children) {
      this.emit('');
      this.node(child, node);
    }
    if (node.role === 'step') this.step(node, v);
  }

  // A screen: the first one is shown, the others stay hidden until a navigation effect shows them.
  step(node: LayoutNode, v: string): void {
    const [width, height] = [node.step?.width ?? this.windowSize[0], node.step?.height ?? this.windowSize[1]];
    if (this.stepsSeen++ > 0) this.emit(`[${v} setHidden:YES];`);
    const marked = (flag: 'primary' | 'cancel'): string => {
      const found = descendants(node).find((child) => child[flag]);
      return found ? `w_${found.id}` : 'nil';
    };
    this.emit(`g_surface.add_step(${v}, ${width}, ${height}, ${marked('primary')}, ${marked('cancel')});`);
    if (hasStepTitles(this.ir)) {
      const title = screenTitle(this.ir, node);
      this.emit(this.i18n && title.kind !== 'literal' ? `g_surface.bind_text(Kind::Page, ${v}, ${textExpr(this.ir, title)});` : `g_surface.page_title(${v}, ${cppString(textOf(title))});`);
    }
  }

  text(node: LayoutNode, parent: LayoutNode): void {
    const v = `w_${node.id}`;
    this.emit(`NSTextField* ${v} = [NSTextField ${node.wrap ? 'wrappingLabelWithString' : 'labelWithString'}:@""];`);
    // It takes the width there is instead of asking for its whole line.
    if (node.wrap) this.emit(`[${v} setSelectable:NO];`, `[${v} setContentCompressionResistancePriority:1 forOrientation:NSLayoutConstraintOrientationHorizontal];`);
    this.font(node, v);
    this.textVariants(node, v);
    const { color } = node.paint;
    if (color !== undefined) this.emit(`[${v} setTextColor:${colorExpr(color)}];`);
    const align = node.paint.textAlign;
    if (this.rtl) {
      // Where a line starts changes with the language: the alignment is set by the apply block.
      this.mirror(`forge_rtl::control(${v}, rtl);`, `[${v} setAlignment:${effective(node, 'textAlign', mirroredAlignment(align), mirroredAlignment)}];`);
    } else if (align !== undefined) this.emit(`[${v} setAlignment:${alignmentName(align)}];`);
    this.content(node, v, false);
    this.attach(node, v, parent, `w_${parent.id}`);
    if (node.wrap && !parent.horizontal && node.stretchInset === undefined) {
      this.emit(`[[[${v} widthAnchor] constraintLessThanOrEqualToAnchor:[w_${parent.id} widthAnchor] constant:${-(parent.padding[1] + parent.padding[3])}] setActive:YES];`);
    }
  }

  button(node: LayoutNode, parent: LayoutNode): void {
    const v = `w_${node.id}`;
    const tag = this.buttonHandlers.length;
    this.buttonHandlers.push(node.handler);
    if (node.choose) {
      const { what, state, filter } = node.choose;
      const extensions = filter ? `@[ ${filter.extensions.map(objcString).join(', ')} ]` : 'nil';
      this.chooses.set(tag, `choose_path([sender window], ${bool(what === 'folder')}, StateId::${state}, ${extensions});`);
    }
    this.emit(`NSButton* ${v} = [[${node.link !== undefined ? 'ForgeLink' : 'NSButton'} alloc] init];`);
    if (node.link !== undefined) this.emit(`[${v} setBordered:NO];`, `[${v} setContentTintColor:[NSColor linkColor]];`);
    this.emit(`[${v} setBezelStyle:NSBezelStyleRounded];`);
    this.font(node, v);
    this.textVariants(node, v);
    this.content(node, v, true);
    this.mirror(`forge_rtl::control(${v}, rtl);`);
    if (node.icon !== undefined) {
      const alone = node.content?.kind === 'literal' && node.content.value === '';
      this.emit(`[${v} setImage:forge_icons::image(forge_icons::icon_${node.icon}, ${BUTTON_ICON_SIZE}, ${BUTTON_ICON_SIZE}, nil)];`);
      this.emit(`[${v} setImagePosition:${alone ? 'NSImageOnly' : 'NSImageLeading'}];`);
      if (!alone) this.emit(`[${v} setImageHugsTitle:YES];`);
    }
    // Without screens the keys are fixed; with screens the surface moves them to the visible one.
    if (stepIds(this.ir).length === 0) {
      if (node.primary) this.emit(`[${v} setKeyEquivalent:@"\\r"];`);
      if (node.cancel) this.emit(`[${v} setKeyEquivalent:@"\\033"];`);
    }
    if (node.disabledDuringDownload && this.i18n) this.emit(`g_surface.bind_download_button(${v});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.emit(`[${v} setTag:${tag}];`, `[${v} setTarget:target];`, `[${v} setAction:@selector(invoke:)];`);
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  // A <checkbox>, or a <radio> of a choice.
  checkbox(node: LayoutNode, parent: LayoutNode): void {
    const v = `w_${node.id}`;
    const flag = flagIndex(this.ir, node.checked!);
    if (node.row) {
      this.row(node, parent, flag);
      return;
    }
    const [made, action] = node.kind === 'radio' ? ['radioButtonWithTitle', `choose${choiceNumber(this.ir, flag)}:`] : ['checkboxWithTitle', 'toggle:'];
    this.emit(`NSButton* ${v} = [NSButton ${made}:@"" target:target action:@selector(${action})];`);
    this.emit(`[${v} setTag:${flag}];`);
    this.font(node, v);
    this.content(node, v, true);
    this.mirror(`forge_rtl::control(${v}, rtl);`);
    this.emit(`g_checks.push_back({${v}, ${flag}});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  row(node: LayoutNode, parent: LayoutNode, flag: number): void {
    const v = `w_${node.id}`;
    const name = (this.rowsName ??= node.id);
    this.emit(`ForgeRow_${name}* ${v} = [ForgeRow_${name} radioButtonWithTitle:@"" target:target action:@selector(choose${choiceNumber(this.ir, flag)}:)];`);
    this.emit(`[${v} setTag:${flag}];`, `${v}.order = ${this.rows++};`);
    this.font(node, v);
    if (node.paint.color !== undefined) this.emit(`${v}.ink = ${colorExpr(node.paint.color)};`);
    this.content(node, v, true);
    if (node.icon !== undefined) this.emit(`${v}.icon = ^(NSColor* color) { return forge_icons::image(forge_icons::icon_${node.icon}, ${BUTTON_ICON_SIZE}, ${BUTTON_ICON_SIZE}, color); };`);
    this.mirror(`forge_rtl::control(${v}, rtl);`);
    if (node.count !== undefined) {
      const count = `count_${node.id}`;
      this.emit(`NSTextField* ${count} = [ForgeCount_${name} labelWithString:@""];`);
      this.font(node, count);
      this.emit(`[${count} setTextColor:[NSColor secondaryLabelColor]];`, `[[${count} cell] setAccessibilityElement:NO];`);
      this.content({ ...node, content: node.count }, count, false);
      this.emit(`${v}.count = ${count};`);
      this.mirror(`forge_rtl::control(${count}, rtl);`);
    }
    this.emit(`g_checks.push_back({${v}, ${flag}});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  // <select group={choice}>: a pop-up with an item per value, tagged with the state it turns on.
  list(node: LayoutNode, parent: LayoutNode): void {
    const v = `w_${node.id}`;
    this.emit(`NSPopUpButton* ${v} = [[NSPopUpButton alloc] initWithFrame:NSZeroRect pullsDown:NO];`);
    this.emit(`[[${v} menu] setAutoenablesItems:NO];`);
    this.font(node, v);
    this.textVariants(node, v);
    for (const option of node.options!) {
      // Into the menu: the pop-up's own addItemWithTitle: takes away an item that has the same title.
      this.emit('{', `  NSMenuItem* item = [[${v} menu] addItemWithTitle:@"" action:nil keyEquivalent:@""];`, `  [item setTag:${flagIndex(this.ir, option.flag)}];`);
      this.emit(this.i18n && option.text.kind !== 'literal' ? `  g_surface.bind_text(Kind::MenuItem, item, ${textExpr(this.ir, option.text)});` : `  [item setTitle:${objcString(textOf(option.text))}];`, '}');
    }
    this.emit(`[${v} setTarget:target];`, `[${v} setAction:@selector(pick:)];`, `g_lists.push_back(${v});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.mirror(`forge_rtl::direction(${v}, rtl);`, `forge_rtl::menu([${v} menu], rtl);`);
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  // <group title>: a titled box around the stack of its children.
  frame(node: LayoutNode, v: string, parent: LayoutNode): void {
    const box = `box_${node.id}`;
    const title = node.title!;
    this.emit(`NSBox* ${box} = [[NSBox alloc] init];`, `[${box} setTranslatesAutoresizingMaskIntoConstraints:NO];`);
    if (this.i18n && title.kind !== 'literal') this.emit(`g_surface.bind_text(Kind::Group, ${box}, ${textExpr(this.ir, title)});`);
    else this.emit(`[${box} setTitle:${objcString(textOf(title))}];`);
    this.emit(`[[${box} contentView] addSubview:${v}];`, '[NSLayoutConstraint activateConstraints:@[',
      ...['top', 'leading', 'bottom', 'trailing'].map((side) => `  [[${v} ${side}Anchor] constraintEqualToAnchor:[[${box} contentView] ${side}Anchor]],`), ']];');
    this.attach(node, box, parent, `w_${parent.id}`);
  }

  // overflow: scroll: the stack of the view is the document of a scroll view, as wide as what is seen of it and at
  // least as high, so that its background and what grows in it fill the view.
  scrolled(node: LayoutNode, v: string, parent: LayoutNode): void {
    const [scroll, clip] = [outer(node), this.classFor('ForgeClip', node.id, clipClass)];
    this.emit(`NSScrollView* ${scroll} = [[NSScrollView alloc] init];`, `[${scroll} setTranslatesAutoresizingMaskIntoConstraints:NO];`,
      `[${scroll} setContentView:[[${clip} alloc] init]];`, `[${scroll} setDrawsBackground:NO];`, `[${scroll} setHasVerticalScroller:YES];`, `[${scroll} setAutohidesScrollers:YES];`,
      `[${scroll} setDocumentView:${v}];`, '[NSLayoutConstraint activateConstraints:@[',
      ...['top', 'leading', 'width'].map((side) => `  [[${v} ${side}Anchor] constraintEqualToAnchor:[[${scroll} contentView] ${side}Anchor]],`),
      `  [[${v} heightAnchor] constraintGreaterThanOrEqualToAnchor:[[${scroll} contentView] heightAnchor]],`, ']];');
    if (node.paint.radius !== undefined) this.emit(`[${scroll} setWantsLayer:YES];`, `[[${scroll} layer] setCornerRadius:${node.paint.radius}];`, `[[${scroll} layer] setMasksToBounds:YES];`);
    this.attach(node, scroll, parent, `w_${parent.id}`);
  }

  // <input lines>: a text view in a scroll view, `lines` high unless CSS says otherwise.
  area(node: LayoutNode, parent: LayoutNode): void {
    const [v, text] = [`w_${node.id}`, `text_${node.id}`];
    const made = this.classFor('ForgeArea', node.id, areaClass);
    const initial = this.ir.states.find((state) => state.id === node.value)!.initial;
    this.emit(`NSScrollView* ${v} = [[NSScrollView alloc] init];`, `[${v} setTranslatesAutoresizingMaskIntoConstraints:NO];`,
      `[${v} setBorderType:NSBezelBorder];`, `[${v} setHasVerticalScroller:YES];`, `[${v} setAutohidesScrollers:YES];`,
      `${made}* ${text} = [[${made} alloc] initWithFrame:NSZeroRect];`,
      `[${text} setAutoresizingMask:NSViewWidthSizable];`, `[${text} setVerticallyResizable:YES];`, `[${text} setMaxSize:NSMakeSize(FLT_MAX, FLT_MAX)];`,
      `[[${text} textContainer] setWidthTracksTextView:YES];`, `[${text} setTextContainerInset:NSMakeSize(0, 3)];`,
      `[${text} setRichText:NO];`, `[${text} setAllowsUndo:YES];`, `[${text} setFont:[NSFont systemFontOfSize:[NSFont systemFontSize]]];`, `[${text} setTextColor:[NSColor textColor]];`,
      // What is typed is kept as it is: addresses and paths are not prose.
      `[${text} setAutomaticQuoteSubstitutionEnabled:NO];`, `[${text} setAutomaticDashSubstitutionEnabled:NO];`,
      `[${text} setAutomaticTextReplacementEnabled:NO];`, `[${text} setAutomaticSpellingCorrectionEnabled:NO];`,
      `[${v} setDocumentView:${text}];`);
    this.font(node, text);
    this.textVariants(node, text);
    this.emit(`[${text} setString:${objcString(textOf(initial))}];`, `[${text} setTag:static_cast<NSInteger>(StateId::${node.value})];`,
      `[${text} setTyped:(id<NSControlTextEditingDelegate>)target];`,
      // It answers what a field is asked.
      `g_surface.add_field(StateId::${node.value}, (NSTextField*)(id)${text});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({(NSControl*)(id)${text}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.mirror(`forge_rtl::direction(${v}, rtl);`, `[${text} setBaseWritingDirection:rtl ? NSWritingDirectionRightToLeft : NSWritingDirectionLeftToRight];`);
    this.attach(node, v, parent, `w_${parent.id}`);
    if (node.height === undefined) {
      const lines = `ceil([[[NSLayoutManager alloc] init] defaultLineHeightForFont:[${text} font]]) * ${node.lines} + 8`;
      // Below required: a height of an @media rule, of a row that stretches it or of flex wins.
      this.emit('{', `  NSLayoutConstraint* high = [[${v} heightAnchor] constraint${node.grow || varies(node, 'grow') ? 'GreaterThanOrEqualTo' : 'EqualTo'}Constant:${lines}];`,
        '  [high setPriority:NSLayoutPriorityDefaultHigh];', '  [high setActive:YES];', '}');
    }
    if (node.width === undefined) this.emit('{', `  NSLayoutConstraint* wide = [[${v} widthAnchor] constraintEqualToConstant:200];`, '  [wide setPriority:NSLayoutPriorityDefaultLow - 1];', '  [wide setActive:YES];', '}');
  }

  // <input>: a field with the text of its state, which follows what is typed.
  input(node: LayoutNode, parent: LayoutNode): void {
    if (node.lines !== undefined) {
      this.area(node, parent);
      return;
    }
    const v = `w_${node.id}`;
    if (node.number !== undefined) {
      const flag = flagIndex(this.ir, node.number);
      this.emit(`NSTextField* ${v} = [NSTextField textFieldWithString:@"${this.ir.flags![flag].number!.initial}"];`);
      this.emit(`static ForgeNumber* typed_${node.id};  // a field does not keep its delegate`, `typed_${node.id} = [[ForgeNumber alloc] init];`);
      this.emit(`[${v} setTag:${flag}];`, `[${v} setDelegate:typed_${node.id}];`);
      this.font(node, v);
      this.mirror(`forge_rtl::control(${v}, rtl);`);
      this.emit(`g_number_fields.push_back({${v}, ${flag}});`);
      if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
      this.attach(node, v, parent, `w_${parent.id}`);
      return;
    }
    const initial = this.ir.states.find((state) => state.id === node.value)!.initial;
    this.emit(`NSTextField* ${v} = [NSTextField textFieldWithString:${objcString(textOf(initial))}];`);
    this.emit(`[${v} setTag:static_cast<NSInteger>(StateId::${node.value})];`, `[${v} setDelegate:target];`);
    this.font(node, v);
    this.mirror(`forge_rtl::control(${v}, rtl);`);
    this.emit(`g_surface.add_field(StateId::${node.value}, ${v});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  // <select language>: a pop-up of English plus one item per language pack; it follows the active language.
  select(node: LayoutNode, parent: LayoutNode): void {
    const v = `w_${node.id}`;
    this.emit(`NSPopUpButton* ${v} = [[NSPopUpButton alloc] initWithFrame:NSZeroRect pullsDown:NO];`);
    this.emit(`[[${v} menu] setAutoenablesItems:NO];`);
    this.font(node, v);
    this.textVariants(node, v);
    for (const [value, name] of node.languages ?? []) {
      this.emit(`add_language_item([${v} menu], ${v}, target, ${cppString(value)}, Text(${cppString(name)}));`);
    }
    this.mirror(`forge_rtl::direction(${v}, rtl);`, `forge_rtl::menu([${v} menu], rtl);`);
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  // <progress>: a bar NSProgressIndicator. A language-download bar is hidden (it takes no space in the stack)
  // until a download runs; the surface shows it and sets its value. The system draws the fill, so `color` is not applied.
  progress(node: LayoutNode, parent: LayoutNode): void {
    const v = `w_${node.id}`;
    const data = node.progress ?? {};
    this.emit(`NSProgressIndicator* ${v} = [[NSProgressIndicator alloc] init];`);
    this.emit(`[${v} setStyle:NSProgressIndicatorStyleBar];`);
    if (data.indeterminate) {
      this.emit(`[${v} setIndeterminate:YES];`, `[${v} startAnimation:nil];`);
    } else {
      this.emit(`[${v} setIndeterminate:NO];`, `[${v} setMinValue:0];`, `[${v} setMaxValue:${data.max ?? 1}];`);
      if (data.source === 'language-download') this.emit(`g_surface.bind_download(${v});`);
      else this.emit(`[${v} setDoubleValue:${data.value ?? 0}];`);
    }
    this.mirror(`forge_rtl::direction(${v}, rtl);`);  // the bar fills from the start
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  // <icon>: an image drawn from the icon's paths; `color` is its currentColor.
  icon(node: LayoutNode, parent: LayoutNode): void {
    const v = `w_${node.id}`;
    const image = (color: string) => `forge_icons::image(forge_icons::icon_${node.icon}, ${node.width}, ${node.height}, ${color})`;
    const color = node.paint.color === undefined ? 'nil' : colorExpr(node.paint.color);
    this.emit(`NSImageView* ${v} = [NSImageView imageViewWithImage:${image(color)}];`);
    this.emit(`[${v} setImageScaling:NSImageScaleProportionallyUpOrDown];`);
    if (varies(node, 'color')) this.vary(`[${v} setImage:${image(effective(node, 'color', color, colorExpr))}];`);
    this.attach(node, v, parent, `w_${parent.id}`);
  }

  // <table>: a table view in a scroll view, its columns and its cells as data.
  table(node: LayoutNode, parent: LayoutNode): void {
    const [v, table] = [`w_${node.id}`, `table_${node.id}`];
    const made = this.classFor('ForgeTable', node.id, tableClass);
    const { columns, rows, group, picked, program } = node.table!;
    this.emit(`NSScrollView* ${v} = [[NSScrollView alloc] init];`, `[${v} setTranslatesAutoresizingMaskIntoConstraints:NO];`,
      `[${v} setBorderType:NSBezelBorder];`, `[${v} setHasVerticalScroller:YES];`, `[${v} setHasHorizontalScroller:YES];`, `[${v} setAutohidesScrollers:YES];`,
      `${made}* ${table} = [[${made} alloc] initWithFrame:NSZeroRect];`,
      `if (@available(macOS 11.0, *)) [${table} setStyle:NSTableViewStylePlain];`,
      `[${table} setColumnAutoresizingStyle:NSTableViewNoColumnAutoresizing];`,
      `[${table} setAllowsColumnReordering:NO];`, `[${table} setAllowsColumnResizing:NO];`, `[${table} setAllowsMultipleSelection:NO];`);
    this.font(node, table);
    // A line of text and little more: a label does not center itself in a taller row.
    this.emit(`[${table} setRowHeight:ceil([[[NSLayoutManager alloc] init] defaultLineHeightForFont:[${table} font] ?: [NSFont systemFontOfSize:[NSFont systemFontSize]]]) + 2];`);
    const titled = columns.some((column) => column.title.kind !== 'literal' || column.title.value !== '');
    if (!titled) this.emit(`[${table} setHeaderView:nil];`);
    for (const column of columns) {
      const call = `[${table} column:${column.width} align:${alignmentName(column.align)}]`;
      if (this.i18n && column.title.kind !== 'literal') this.emit(`g_surface.bind_text(Kind::Column, ${call}, ${textExpr(this.ir, column.title)});`);
      else this.emit(`[${call} setTitle:${objcString(textOf(column.title))}];`);
    }
    const cells = rows.flatMap((row) => row.cells);
    if (program !== undefined) {
      // Its rows come and go with what the program says: see macos-program.ts.
      const listing = `rows_${node.id}`;
      this.emit(`${table}.cellText = ^NSString*(NSInteger at) { return [NSString stringWithUTF8String:${listing}.cells[static_cast<std::size_t>(at)].c_str()] ?: @""; };`,
        `${table}.picks = YES;`, `${table}.picked = ^(NSInteger row) { ${listing}.select(static_cast<int>(row)); };`, `g_${listing} = ${table};`);
    } else if (cells.length > 0) {
      this.emit(`${table}.lines = ${rows.length};`);
      if (this.i18n && cells.some((cell) => cell.kind !== 'literal')) {
        const data = `cells_${node.id}`;
        this.emit(`static const Text ${data}[] = {${cells.map((cell) => textExpr(this.ir, cell)).join(', ')}};`,
          `${table}.cellText = ^NSString*(NSInteger at) { return [NSString stringWithUTF8String:render(${data}[at]).c_str()]; };`,
          `g_surface.add_table(${table}, ${data}, ${cells.length});`);
      } else {
        this.emit('{', `  NSArray<NSString*>* cells = @[ ${cells.map((cell) => objcString(textOf(cell))).join(', ')} ];`,
          `  ${table}.cellText = ^NSString*(NSInteger at) { return cells[static_cast<NSUInteger>(at)]; };`, '}');
      }
    }
    this.emit(`[${table} setDataSource:${table}];`, `[${table} setDelegate:${table}];`, `[${v} setDocumentView:${table}];`);
    if (group !== undefined) {
      const first = rows.findIndex((row) => row.value === picked);
      this.emit(`${table}.picks = YES;`, `g_tables.push_back({${table}, ${first}});`);
      const flags = tableFlags(this.ir, node.table!);
      if (flags.length > 0) {
        this.emit(`${table}.picked = ^(NSInteger row) {`, ...flags.map(({ flag, row }) => `  g_flags[${flag}] = row == ${row};`), '  sync_flags();', '};');
      }
      if (first >= 0) this.emit(`[${table} selectRowIndexes:[NSIndexSet indexSetWithIndex:${first}] byExtendingSelection:NO];`);
    }
    this.mirror(`forge_rtl::direction(${v}, rtl);`, `forge_rtl::direction(${table}, rtl);`);
    // A table that is turned around has no selection any more.
    if (program !== undefined) this.mirror(`pick_row(${table}, rows_${node.id});`);
    if (titled) this.mirror(`forge_rtl::direction([${table} headerView], rtl);`);
    columns.forEach((column, i) => this.mirror(`[[[${table} tableColumns][${i}] headerCell] setAlignment:${mirroredAlignment(column.align)}];`));
    this.mirror(`[${table} reloadDataForRowIndexes:[NSIndexSet indexSetWithIndexesInRange:NSMakeRange(0, static_cast<NSUInteger>([${table} numberOfRows]))] columnIndexes:[NSIndexSet indexSetWithIndexesInRange:NSMakeRange(0, ${columns.length})]];`);
    this.attach(node, v, parent, `w_${parent.id}`);
    // Its natural size, at least that where it grows. Above what holds a stack tight, below what resizes a window.
    for (const [side, size, along] of [['width', TABLE_WIDTH, parent.horizontal], ['height', TABLE_HEIGHT, !parent.horizontal]] as const) {
      if (node[side] !== undefined) continue;
      const grows = (node.grow || varies(node, 'grow')) && (along || varies(parent, 'horizontal'));
      this.emit('{', `  NSLayoutConstraint* natural = [[${v} ${side}Anchor] constraint${grows ? 'GreaterThanOrEqualTo' : 'EqualTo'}Constant:${size}];`,
        `  [natural setPriority:${this.firm.has(`${node.id} ${side === 'width'}`) ? FIRM : 'NSLayoutPriorityDefaultLow + 10'}];`, '  [natural setActive:YES];', '}');
    }
  }

  node(node: LayoutNode, parent: LayoutNode | undefined): void {
    if (node.kind === 'icon' && parent) this.icon(node, parent);
    else if (node.kind === 'progress' && parent) this.progress(node, parent);
    else if (node.options && parent) this.list(node, parent);
    else if (node.kind === 'select' && parent) this.select(node, parent);
    else if (node.kind === 'text' && parent) this.text(node, parent);
    else if (node.kind === 'button' && parent) this.button(node, parent);
    else if ((node.kind === 'checkbox' || node.kind === 'radio') && parent) this.checkbox(node, parent);
    else if (node.kind === 'input' && parent) this.input(node, parent);
    else if (node.table && parent) this.table(node, parent);
    else this.container(node, parent);
    if (node.when) this.emit(this.i18n ? `g_surface.add_${node.when === 'language-failed' ? 'failed' : 'downloading'}_view(${outer(node)});` : `[${outer(node)} setHidden:YES];`);
    if (node.contextMenu) this.contextMenu(node);
  }
}

// One action for each choice: AppKit turns off the radios beside one that goes on, even from code, when they share
// an action. What it turns off within a choice, sync_flags() sets again as the flags have it.
function choiceActions(ir: Ir, saved: boolean): string {
  return choiceNumbers(ir)
    .map((n) => `- (void)choose${n}:(NSButton*)sender {
  choose_flag(static_cast<int>(sender.tag));
  sync_flags();${saved ? '\n  save_flags();' : ''}
}
`)
    .join('');
}

// The stored texts: the surface keeps them in g_text, whatever changes one (typing, set_state, a dialog).
function withSavedTexts(source: string, texts: Ir['states'], translated: boolean): string {
  if (texts.length === 0) return source;
  const type = translated ? 'const Text&' : 'const char*';
  const index = `  static int saved_text(StateId id) { return ${texts.map((state, i) => `id == StateId::${state.id} ? ${i} : `).join('')}-1; }\n`;
  const shown = translated
    ? `  // A Text points at the characters: they are copied where only this changes them.
  // sync_flags() holds all of them before drawing once: drawn after each, another field would get its old text back.
  void hold_text(int at, StateId id, const std::string& value) {
    held_[at] = value;
    const std::size_t index = static_cast<std::size_t>(id);
    if (states_.size() <= index) states_.resize(index + 1);
    states_[index] = Text(held_[at].c_str());
  }
  std::string held_[${texts.length}];
`
    : '';
  return source
    .replace('\nclass CocoaSurface ', '\nvoid keep_text(int at, const std::string& value);\n\nclass CocoaSurface ')
    .replace(`  void set_state(StateId id, ${type} text) override {\n`, () => `${index}${shown}  void set_state(StateId id, ${type} text) override {
    const int at = saved_text(id);
    if (at >= 0) return keep_text(at, ${translated ? 'render(text)' : 'text'});
    show_state(id, text);
  }
  void show_state(StateId id, ${type} text) {\n`);
}

// From this many stored states and texts, a table that saved_macos.hpp reads and writes is smaller than a line of code
// for each, which every window repeats.
const SAVED_IN_TABLE = 16;
export const savesByTable = (ir: Ir): boolean =>
  (ir.flags ?? []).filter((flag) => flag.save !== undefined).length + ir.states.filter((state) => state.save !== undefined).length >= SAVED_IN_TABLE;

// The states that are on or off: the boxes that show them and the controls they enable. Stored texts are kept the
// same way, in an app with or without those.
function withFlags(source: string, ir: Ir, texts: Ir['states'], translated: boolean, said: string[]): string {
  const flags = ir.flags ?? [];
  const lists = hasLists(ir.root);
  // In their order: what a state is made of always comes before it.
  const computed = flags.flatMap((flag, i) => {
    if (!flag.derived) return [];
    const at = (id: string) => `g_flags[${flagIndex(ir, id)}]`;
    return [`  g_flags[${i}] = ${flag.derived.op === 'not' ? `!${at(flag.derived.of)}` : flag.derived.of.map(at).join(' && ')};\n`];
  }).join('');
  const globals = `namespace {

${flags.length === 0 ? '' : `bool g_flags[${flags.length}] = {${flags.map((flag) => flag.initial).join(', ')}};
std::vector<std::pair<NSButton*, int>> g_checks;
std::vector<std::pair<NSControl*, int>> g_enabled;
`}${texts.length === 0 ? '' : `std::string g_text[${texts.length}] = {${texts.map((state) => cppString(textOf(state.initial))).join(', ')}};\n`}${source.includes('g_marks.push_back') ? 'std::vector<std::pair<NSMenuItem*, int>> g_marks;  // menu items that show a state\n' : ''}${source.includes('g_greyed.push_back') ? 'std::vector<std::pair<NSMenuItem*, int>> g_greyed;  // menu items a state enables\n' : ''}${source.includes('forge_dot()') ? DOT : ''}${lists ? 'std::vector<NSPopUpButton*> g_lists;\n' : ''}${shows(ir.root) ? 'std::vector<std::pair<NSView*, int>> g_visible;\n' : ''}
${choiceTable(ir)}${numberTables(ir)}${hasNumbers(ir) ? 'std::vector<std::pair<NSTextField*, int>> g_number_fields;\n\n' : ''}void sync_flags() {
${said.map((line) => `  ${line}\n`).join('')}${computed}${flags.length === 0 ? '' : `  for (const auto& box : g_checks) [box.first setState:g_flags[box.second] ? NSControlStateValueOn : NSControlStateValueOff];
  for (const auto& control : g_enabled) [control.first setEnabled:g_flags[control.second]];
`}${texts.map((state, i) => (translated ? `  g_surface.hold_text(${i}, StateId::${state.id}, g_text[${i}]);\n` : `  g_surface.show_state(StateId::${state.id}, g_text[${i}].c_str());\n`)).join('')}${translated && texts.length > 0 ? '  g_surface.refresh_all();\n' : ''}${source.includes('g_marks.push_back') ? '  for (const auto& item : g_marks) [item.first setState:g_flags[item.second] ? NSControlStateValueOn : NSControlStateValueOff];\n' : ''}${source.includes('g_greyed.push_back') ? '  for (const auto& item : g_greyed) [item.first setEnabled:g_flags[item.second]];\n' : ''}${lists ? `  for (NSPopUpButton* list : g_lists) {
    for (NSMenuItem* item in [list itemArray])
      if (g_flags[item.tag]) [list selectItem:item];
  }
` : ''}${hasNumbers(ir) ? `  for (const auto& field : g_number_fields) {
    if (field.first.currentEditor) continue;  // being typed in
    long typed = 0;  // a field that is right, or marked wrong, is left as it is
    if (g_flags[field.second] || (read_number(field.first.stringValue.UTF8String, field.second, &typed) && typed == g_number[field.second])) continue;
    [field.first setStringValue:[NSString stringWithFormat:@"%ld", g_number[field.second]]];
  }
` : ''}${shows(ir.root) ? '  for (const auto& view : g_visible) [view.first setHidden:!g_flags[view.second]];\n' : ''}}

}  // namespace

`;
  const saved = flags.map((flag, i) => [flag.save, i] as const).filter(([name]) => name !== undefined);
  const stores = saved.length > 0 || texts.length > 0;
  // Default for what the app opens: the program that had each kind is remembered and gets it back.
  const associating = (ir.flags ?? []).findIndex((flag) => flag.associate);
  const kinds = [...schemesOf(ir).map((scheme) => `{@"${scheme}", YES}`), ...filesOf(ir).map((file) => `{@"${file.extension}", NO}`)];
  const associate = associating < 0 ? '' : `#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
// These are synchronous, so that the choice is made before the setup screens restart the program.
void set_default(bool on) {
  NSString* mine = [[NSBundle mainBundle] bundleIdentifier];
  if (!mine) return;
  NSUserDefaults* defaults = [NSUserDefaults standardUserDefaults];
  const std::pair<NSString*, BOOL> kinds[] = {${kinds.join(', ')}};
  for (const auto& kind : kinds) {
    NSString* type = kind.second ? kind.first
        : CFBridgingRelease(UTTypeCreatePreferredIdentifierForTag(kUTTagClassFilenameExtension, (__bridge CFStringRef)kind.first, nullptr));
    NSString* key = [@"previous." stringByAppendingString:kind.first];
    NSString* now = CFBridgingRelease(kind.second ? LSCopyDefaultHandlerForURLScheme((__bridge CFStringRef)type) : LSCopyDefaultRoleHandlerForContentType((__bridge CFStringRef)type, kLSRolesAll));
    const BOOL ours = now && [now caseInsensitiveCompare:mine] == NSOrderedSame;
    NSString* target = on ? mine : [defaults stringForKey:key];
    if (on && now && !ours) [defaults setObject:now forKey:key];
    if (!target || (!on && !ours)) continue;
    if (kind.second) LSSetDefaultHandlerForURLScheme((__bridge CFStringRef)type, (__bridge CFStringRef)target);
    else LSSetDefaultRoleHandlerForContentType((__bridge CFStringRef)type, kLSRolesAll, (__bridge CFStringRef)target);
  }
}
#pragma clang diagnostic pop

`;
  // At login: a launch agent of the person that opens the program.
  const starting = (ir.flags ?? []).findIndex((flag) => flag.autostart);
  const autostart = starting < 0 ? '' : `void set_autostart(bool on) {
  NSString* label = [[NSBundle mainBundle] bundleIdentifier] ?: ${objcString(ir.app.name)};
  NSString* folder = [NSHomeDirectory() stringByAppendingPathComponent:@"Library/LaunchAgents"];
  NSString* path = [folder stringByAppendingPathComponent:[label stringByAppendingString:@".plist"]];
  if (!on) {
    [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
    return;
  }
  [[NSFileManager defaultManager] createDirectoryAtPath:folder withIntermediateDirectories:YES attributes:nil error:nil];
  NSDictionary* agent = @{@"Label": label, @"ProgramArguments": @[[[NSBundle mainBundle] executablePath]], @"RunAtLoad": @YES};
  [agent writeToFile:path atomically:YES];
}

`;
  // Kept in the preferences of the program; a value of another kind is ignored.
  const keep = texts.length === 0 ? '' : `void keep_text(int at, const std::string& value) {
  g_text[at] = value;
  sync_flags();
  save_flags();
}

`;
  const tabled = stores && savesByTable(ir);
  const entries = [
    ...saved.map(([name, i]) => {
      const { number, choice } = ir.flags![i];
      if (number) return `{"${name}", nullptr, ${number.min}, ${number.max}, ${i}, forge_saved::Kind::Number}`;
      return choice?.value === undefined
        ? `{"${name}", nullptr, 0, 0, ${i}, forge_saved::Kind::Flag}`
        : `{"${name}", "${choice.value}", 0, 0, ${i}, forge_saved::Kind::Choice}`;
    }),
    ...texts.map((state, i) => `{"${state.save}", nullptr, 0, 0, ${i}, forge_saved::Kind::Text}`),
  ];
  const table = `const forge_saved::Entry SAVED[] = {\n${entries.map((entry) => `  ${entry},\n`).join('')}};\n\n`;
  const store = `{${flags.length === 0 ? 'nullptr' : 'g_flags'}, ${hasNumbers(ir) ? 'g_number' : 'nullptr'}, ${texts.length === 0 ? 'nullptr' : 'g_text'}, ${hasChoices(ir) ? 'choose_flag' : 'nullptr'}}`;
  const byTable = (op: 'load' | 'save') => `  forge_saved::${op}([NSUserDefaults standardUserDefaults], SAVED, ${entries.length}, ${store});\n`;
  const after = `${starting < 0 ? '' : `  set_autostart(g_flags[${starting}]);\n`}${associating < 0 ? '' : `  set_default(g_flags[${associating}]);\n`}`;
  const reading = () => `  NSUserDefaults* defaults = [NSUserDefaults standardUserDefaults];
${saved.map(([name, i]) => {
    const range = ir.flags![i].number;
    if (range) return `  if (NSNumber* value = [defaults objectForKey:@"${name}"]; [value isKindOfClass:[NSNumber class]] && value.integerValue >= ${range.min} && value.integerValue <= ${range.max}) g_number[${i}] = value.integerValue;\n`;
    const value = ir.flags![i].choice?.value;
    return value === undefined
      ? `  if (id value = [defaults objectForKey:@"${name}"]; [value isKindOfClass:[NSNumber class]]) g_flags[${i}] = [value boolValue];\n`
      : `  if (id value = [defaults objectForKey:@"${name}"]; [value isKindOfClass:[NSString class]]) {\n    if ([value isEqual:@"${value}"]) choose_flag(${i});\n  }\n`;
  }).join('')}${texts.map((state, i) => `  if (id value = [defaults objectForKey:@"${state.save}"]; [value isKindOfClass:[NSString class]]) g_text[${i}] = [value UTF8String];\n`).join('')}`;
  const writing = () => `  NSUserDefaults* defaults = [NSUserDefaults standardUserDefaults];
${saved.map(([name, i]) => {
    if (ir.flags![i].number) return `  [defaults setInteger:g_number[${i}] forKey:@"${name}"];\n`;
    const value = ir.flags![i].choice?.value;
    return value === undefined ? `  [defaults setBool:g_flags[${i}] forKey:@"${name}"];\n` : `  if (g_flags[${i}]) [defaults setObject:@"${value}" forKey:@"${name}"];\n`;
  }).join('')}${texts.map((state, i) => `  [defaults setObject:[NSString stringWithUTF8String:g_text[${i}].c_str()] forKey:@"${state.save}"];\n`).join('')}`;
  const stored = !stores ? '' : `${associate}${autostart}${tabled ? table : ''}void load_flags() {
${tabled ? byTable('load') : reading()}}

void save_flags() {
${tabled ? byTable('save') : writing()}${after}}

`;
  const written = !stores ? source : source.replace('    [window makeKeyAndOrderFront:nil];', '    load_flags();\n    [window makeKeyAndOrderFront:nil];');
  return written
    .replace('@interface ForgeTarget', () => `${globals.replace('}  // namespace\n', () => `${stored}${keep}}  // namespace\n`)}@interface ForgeTarget`)
    .replace('@implementation ForgeTarget\n', `${hasNumbers(ir) ? `// What is typed is kept while it is a number of the range; leaving the field with anything else says so.
@interface ForgeNumber : NSObject <NSTextFieldDelegate>
@end

@implementation ForgeNumber
- (void)controlTextDidChange:(NSNotification*)note {
  NSTextField* field = note.object;
${flags.some((flag) => flag.unsaved) ? '  sync_flags();  // what is being typed counts as unsaved\n' : ''}  long typed = 0;
  if (!g_flags[field.tag] || !read_number(field.stringValue.UTF8String, static_cast<int>(field.tag), &typed)) return;
  g_flags[field.tag] = false;  // only the message goes: a part of a number is not taken
  sync_flags();
}
- (void)controlTextDidEndEditing:(NSNotification*)note {
  NSTextField* field = note.object;
  long typed = 0;
  const bool good = read_number(field.stringValue.UTF8String, static_cast<int>(field.tag), &typed);
  g_flags[field.tag] = !good;
  if (!good || typed == g_number[field.tag]) {
    sync_flags();
    return;
  }
  g_number[field.tag] = typed;
  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}
@end

` : ''}@implementation ForgeTarget
${flags.length === 0 ? '' : `- (void)toggle:(NSButton*)sender {
  g_flags[sender.tag] = sender.state == NSControlStateValueOn;
  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}
`}${source.includes('@selector(mark:)') ? `- (void)mark:(NSMenuItem*)sender {
  g_flags[sender.tag] = !g_flags[sender.tag];
  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}
` : ''}${choiceActions(ir, saved.length > 0)}${lists ? `- (void)pick:(NSPopUpButton*)sender {
  choose_flag(static_cast<int>(sender.selectedTag));
  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}
` : ''}`)
    .replace('    [window makeKeyAndOrderFront:nil];', '    sync_flags();\n    [window makeKeyAndOrderFront:nil];')
    .replace('#include "forge_app.hpp"\n', `#include "forge_app.hpp"\n${tabled ? '#include "saved_macos.hpp"\n' : ''}${texts.length > 0 ? '#include <string>\n' : ''}#include <utility>\n#include <vector>\n`);
}

// Header texts and __() cells of the tables follow the language.
function withTableTexts(source: string): string {
  let out = source;
  const columns = out.includes('g_surface.bind_text(Kind::Column, ');
  if (columns) {
    out = out.replace(/^( +)case Kind::Window: /m, (line, indent: string) => `${indent}case Kind::Column:\n${indent}  [(NSTableColumn*)bound.object setTitle:value];\n${indent}  [[[(NSTableColumn*)bound.object tableView] headerView] setNeedsDisplay:YES];\n${indent}  break;\n${line}`)
      .replace(/(enum class Kind \{[^}]*) \};/, '$1, Column };');
  }
  if (!out.includes('g_surface.add_table(')) return out;
  return out
    .replace('  // A bar that shows the language download', `  // A table with translated cells: drawn again only when one of them reads differently.
  void add_table(NSTableView* table, const Text* cells, int count) { tables_.push_back({table, cells, count, ""}); }
  struct Cells {
    NSTableView* table;
    const Text* cells;
    int count;
    std::string shown;
  };
  std::vector<Cells> tables_;

  // A bar that shows the language download`)
    .replace('    const std::string active = active_language();', `    for (Cells& made : tables_) {
      std::string now;
      for (int i = 0; i < made.count; ++i) now += render(made.cells[i]) + '\\n';
      if (now == made.shown) continue;
      made.shown = now;
      [made.table reloadDataForRowIndexes:[NSIndexSet indexSetWithIndexesInRange:NSMakeRange(0, static_cast<NSUInteger>([made.table numberOfRows]))]
                            columnIndexes:[NSIndexSet indexSetWithIndexesInRange:NSMakeRange(0, static_cast<NSUInteger>([made.table numberOfColumns]))]];
    }
    const std::string active = active_language();`);
}

// <input> and <group title>: the fields follow their states both ways, and translated titles follow the language.
function withFields(source: string, ir: Ir, translated: boolean): string {
  let out = source;
  if (out.includes('g_surface.bind_text(Kind::Group, ')) {
    out = out
      .replace(/(enum class Kind \{[^}]*Menu[^}]*?) \};/, '$1, Group };')
      .replace(/^( +)case Kind::Window: /m, (line, indent: string) => `${indent}case Kind::Group: [(NSBox*)bound.object setTitle:value]; break;\n${line}`);
  }
  if (!out.includes('g_surface.add_field(')) return out;
  const value = translated ? 'render(states_[index])' : 'text';
  const update = (list: string) => `for (const auto& field : fields_) {
${list}      if (![[field.second stringValue] isEqualToString:value]) [field.second setStringValue:value];
    }`;
  out = out.replace(/class CocoaSurface : public Surface \{\n public:\n/, (head) => `${head}  void add_field(StateId id, NSTextField* field) { fields_.push_back({id, field}); }\n  std::vector<std::pair<StateId, NSTextField*>> fields_;\n`);
  if (translated) {
    out = out.replace('    const std::string active = active_language();', `    ${update(`      const std::size_t index = static_cast<std::size_t>(field.first);
      if (index >= states_.size()) continue;
      NSString* value = [NSString stringWithUTF8String:${value}.c_str()];
`)}\n    const std::string active = active_language();`);
  } else {
    out = out.replace('    NSString* value = [NSString stringWithUTF8String:text];\n', (line) => `${line}    ${update(`      if (field.first != id) continue;
`)}\n`);
  }
  const typed = translated ? `g_typed[sender.tag] = [[sender stringValue] UTF8String];
  g_surface.set_state(static_cast<StateId>(sender.tag), Text(g_typed[sender.tag].c_str()));` : 'g_surface.set_state(static_cast<StateId>(sender.tag), [[sender stringValue] UTF8String]);';
  return out
    .replace('@interface ForgeTarget', `${translated ? `namespace {\nstd::string g_typed[${ir.states.length}];  // a Text points at what was typed\n}\n\n` : ''}@interface ForgeTarget`)
    .replace('@implementation ForgeTarget\n', `@interface ForgeTarget () <NSTextFieldDelegate>
@end

@implementation ForgeTarget
- (void)controlTextDidChange:(NSNotification*)note {
  NSTextField* sender = note.object;
  ${typed}
}
`)
    .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include <string>\n#include <utility>\n#include <vector>\n');
}

export function generateMacosUi(ir: Ir, i18n?: I18nGenOptions, screensAppId?: string): string {
  const { root } = ir;
  if (hasLanguageSelect(root) && (!i18n || i18n.packs.length === 0)) throw new Error('<select language> needs at least one language pack');
  checkProgressSources(root, i18n !== undefined);
  const layout = layoutOf(root, languageChoices(i18n));
  const rootWidth = layout.width ?? DEFAULT_WIDTH;
  const rootHeight = layout.height ?? DEFAULT_HEIGHT;
  const firstStep = layout.children.find((child) => child.role === 'steps')?.children[0]?.step;
  const width = firstStep?.width ?? rootWidth;
  const height = firstStep?.height ?? rootHeight;
  const emitter = new Emitter(ir, i18n);
  emitter.windowSize = [rootWidth, rootHeight];
  // The menu bar is of the whole app: a field in any of its windows asks for Edit.
  emitter.typing = [root, ...(ir.windows ?? []).map((window) => window.root)].some(hasInput);
  emitter.node(layout, undefined);
  if (layout.menubar) emitter.menubar(layout, quitItem(ir, i18n));
  else if (emitter.typing) emitter.editMenu(new Set());
  // A view that scrolls has no size of its own: without this the window would shrink when it is hidden, and it would
  // come back with no room. The window is never smaller than its CSS size, as when the person resizes it.
  if (stepIds(ir).length === 0 && [...emitter.classes.keys()].some((name) => /^Forge(Clip|Table)_/.test(name))) {
    emitter.emit(`[[[content widthAnchor] constraintGreaterThanOrEqualToConstant:${width}] setActive:YES];`, `[[[content heightAnchor] constraintGreaterThanOrEqualToConstant:${height}] setActive:YES];`);
  }
  if (layout.tray) emitter.tray(layout.tray);
  const cases = emitter.buttonHandlers
    .map((handler, tag) => {
      const does = handler === undefined ? emitter.chooses.get(tag) : `action_${handler}(g_surface);`;
      return does === undefined ? '' : `    case ${tag}:\n      ${does}\n      break;\n`;
    })
    .join('');
  const ui = withStepMembers(i18n ? i18nUi(ir, i18n, emitter, width, height, cases) : plainUi(ir, emitter, width, height, cases), ir, 'macos');
  if (emitter.rtl) emitter.mirror('forge_rtl::menu([NSApp mainMenu], rtl);');
  const applied = emitter.variantLines.length === 0 && !emitter.rtl ? ui : withVariants(ui, emitter);
  const mirrored = emitter.rtl ? withMirroring(applied) : applied;
  const boxed = mirrored.includes('[[ForgeBox alloc]') ? mirrored.replace('@interface ForgeTarget', `${SYSTEM_BOX}\n@interface ForgeTarget`) : mirrored;
  const source = boxed.includes('forge_shade(') ? boxed.replace('@interface ForgeTarget', `${SHADE}\n@interface ForgeTarget`) : boxed;
  const linked = source.includes('[[ForgeLink alloc]') ? source.replace('@interface ForgeTarget', `${LINK_BOX}\n@interface ForgeTarget`) : source;
  const rowed = emitter.rowsName === undefined ? linked : linked.replace('@interface ForgeTarget', `${rowClasses(emitter.rowsName)}\n@interface ForgeTarget`);
  const classed = [...emitter.classes.values()].reduce((out, made) => out.replace('@interface ForgeTarget', () => `${made}\n@interface ForgeTarget`), rowed);
  const translated = (i18n?.packs.length ?? 0) > 0;
  const tabled = withTableTexts(classed.includes('g_tables.push_back') ? classed.replace('@interface ForgeTarget', () => `${TABLES}@interface ForgeTarget`) : classed);
  const choosing = emitter.chooses.size === 0 ? tabled : tabled.replace('@interface ForgeTarget', () => `${choosePath(ir.states.length, translated)}\n@interface ForgeTarget`);
  const texts = savedTexts(ir, root);
  const kept = withSavedTexts(choosing, texts, translated);
  const flagged = ir.flags || texts.length > 0 ? withFlags(kept, ir, texts, translated, screensAppId === undefined ? programFlagLines(ir) : []) : kept;
  const filled = withFields(flagged, ir, translated);
  const fielded = withMacProgram(filled, ir, translated, screensAppId === undefined);
  // Files and links the app says it opens arrive here; without this the system says it cannot open them.
  const opening = ir.app.opens ? fielded.replace('@implementation ForgeTarget\n', '@implementation ForgeTarget\n- (void)application:(NSApplication*)app openURLs:(NSArray<NSURL*>*)urls {\n}\n') : fielded;
  const window = screensAppId === undefined ? opening : asSetupScreens(opening, ir, 'macos', screensAppId, (i18n?.packs.length ?? 0) > 0);
  const windowed = endingWithMain(withWindowMembers(window, ir, 'macos'), ir, 'macos');
  const trayed = layout.tray ? withMacTray(windowed) : windowed;
  return ir.icons ? trayed.replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include "forge_icons.hpp"\n#include "icon_macos.hpp"\n') : trayed;
}

// @media variants: a block with the code that applies them runs at start and whenever the window is resized.
function withVariants(source: string, emitter: Emitter): string {
  const lines = emitter.rtl
    ? ['      const BOOL rtl = active_rtl();', '      forge_rtl::reset();', ...emitter.variantLines, ...emitter.mirrorLines]
    : emitter.variantLines;
  const apply = `    g_apply = ^(CGFloat w, CGFloat h) {
      (void)w;
      (void)h;
${lines.join('\n')}
    };
    [window setDelegate:target];
    g_apply([content frame].size.width, [content frame].size.height);

`;
  const resize = `@implementation ForgeTarget

// The window size, not the screen, is what @media measures.
- (void)windowDidResize:(NSNotification*)notification {
  const NSSize size = [[(NSWindow*)[notification object] contentView] frame].size;
  if (g_apply) g_apply(size.width, size.height);
}
`;
  return source
    .replace('@interface ForgeTarget : NSObject <NSApplicationDelegate>', 'static void (^g_apply)(CGFloat, CGFloat);\n\n@interface ForgeTarget : NSObject <NSApplicationDelegate, NSWindowDelegate>')
    .replace('@implementation ForgeTarget\n', resize)
    .replace('    [window makeKeyAndOrderFront:nil];', `${apply}    [window makeKeyAndOrderFront:nil];`);
}

// The apply block also runs after a change of language and of screen.
function withMirroring(source: string): string {
  return source
    .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include "rtl_macos.hpp"\n')
    .replace('  // A bar that shows the language download', '  // Runs after every change of the texts and of the screen: the window may have to be mirrored again.\n  void (^after_refresh)() = nil;\n\n  // A bar that shows the language download')
    .replace('      if (downloading) [bar setDoubleValue:download_progress("")];\n    }\n', (loop) => `${loop}    if (after_refresh) after_refresh();\n`)
    .replace('    [window_ setContentSize:NSMakeSize(steps_[index].width, steps_[index].height)];\n', (resize) => `${resize}    if (after_refresh) after_refresh();\n`)
    .replace('    [window makeKeyAndOrderFront:nil];', (show) => `    g_surface.after_refresh = ^{ g_apply([content frame].size.width, [content frame].size.height); };\n${show}`);
}

// forge's own Quit, for an app whose menus have no role="quit".
function quitItem(ir: Ir, i18n: I18nGenOptions | undefined): string[] {
  const words = `Quit ${ir.app.displayName ?? ir.app.name}`;
  if (!i18n) return [`[appMenu addItemWithTitle:${objcString(words)} action:@selector(terminate:) keyEquivalent:@"q"];`];
  return ['NSMenuItem* quitItem = [appMenu addItemWithTitle:@"" action:@selector(terminate:) keyEquivalent:@"q"];', `g_surface.bind_text(Kind::MenuItem, quitItem, Text::tr(${cppString(words)}));`];
}

const indented = (lines: string[]): string => lines.map((line) => `${INDENT}${line}\n`).join('');
const applicationMenu = (emitter: Emitter, quit: string[]): string => indented(emitter.application ?? quit);
const appMenus = (emitter: Emitter): string => indented(emitter.menuLines);

// A window with screens has the size of the current screen: the user cannot resize it.
function windowParts(ir: Ir): { steps: boolean; mask: string; startSteps: string } {
  const steps = stepIds(ir).length > 0;
  return { steps, mask: steps ? '' : ' |\n                             NSWindowStyleMaskResizable', startSteps: steps ? '    g_surface.start_steps(window);\n' : '' };
}

function plainUi(ir: Ir, emitter: Emitter, width: number, height: number, cases: string): string {
  const { root } = ir;
  const { steps, mask, startSteps } = windowParts(ir);
  return `// Generated by forge. Do not edit.
#import <Cocoa/Cocoa.h>

#include <vector>

#include "forge_app.hpp"

using namespace forge_app;

namespace {

class CocoaSurface : public Surface {
 public:
  void bind(StateId id, NSControl* control, bool is_title) { bindings_.push_back({id, control, is_title}); }

  void set_state(StateId id, const char* text) override {
    NSString* value = [NSString stringWithUTF8String:text];
    for (const Binding& binding : bindings_) {
      if (binding.id != id) continue;
      if (binding.is_title) {
        [(NSButton*)binding.control setTitle:value];
      } else {
        [binding.control setStringValue:value];
      }
    }
  }

 private:
  struct Binding {
    StateId id;
    NSControl* control;
    bool is_title;
  };
  std::vector<Binding> bindings_;
};

CocoaSurface g_surface;

}  // namespace

@interface ForgeTarget : NSObject <NSApplicationDelegate>
- (void)invoke:(NSButton*)sender;
@end

@implementation ForgeTarget

- (void)invoke:(NSButton*)sender {
  switch (sender.tag) {
${cases}  }
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication*)app {
  return YES;
}

@end

int forge_app::run_ui(int argc, char** argv) {
  (void)argc;
  (void)argv;
  @autoreleasepool {
    NSApplication* app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    ForgeTarget* target = [[ForgeTarget alloc] init];
    [app setDelegate:target];

    NSMenu* menubar = [[${emitter.menuBarClass} alloc] init];
    NSMenuItem* appItem = [[NSMenuItem alloc] init];
    [menubar addItem:appItem];
    NSMenu* appMenu = [[NSMenu alloc] init];
${applicationMenu(emitter, quitItem(ir, undefined))}    [appItem setSubmenu:appMenu];
${appMenus(emitter)}    [app setMainMenu:menubar];

    NSWindow* window = [[NSWindow alloc]
        initWithContentRect:NSMakeRect(0, 0, ${width}, ${height})
                  styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable${mask})
                    backing:NSBackingStoreBuffered
                      defer:NO];
    [window setTitle:${objcString(root.title ? textOf(root.title) : (ir.app.displayName ?? ir.app.name))}];
    ${steps ? '' : `[window setContentMinSize:NSMakeSize(${width}, ${height})];`}
    [window center];
    NSView* content = [window contentView];

${emitter.lines.join('\n')}

${startSteps}    [window makeKeyAndOrderFront:nil];
    [app activateIgnoringOtherApps:YES];
    [app run];
  }
  return 0;
}
`;
}

const I18N_SURFACE = `// Generated by forge. Do not edit.
#import <Cocoa/Cocoa.h>

#include <string>
#include <vector>

#include "forge_app.hpp"

using namespace forge_app;

namespace {

enum class Kind { Label, Button, Window, MenuItem, Menu };

class CocoaSurface : public Surface {
 public:
  // A control, window or menu whose text is a fixed message, or follows a state.
  void bind_text(Kind kind, id object, const Text& text) { bound_.push_back({kind, object, -1, text}); }
  void bind_state(Kind kind, id object, StateId state) { bound_.push_back({kind, object, static_cast<int>(state), Text()}); }
  // A language choice: a menu item (checked = the stored choice) or an item of a pop-up (selected = the active language).
  void bind_language(NSMenuItem* item, NSPopUpButton* popup, const char* value, const Text& name) {
    choices_.push_back({item, popup, value, name});
  }

  // A bar that shows the language download: hidden (and out of the layout) until one runs.
  void bind_download(NSProgressIndicator* bar) { bars_.push_back(bar); }

  void set_state(StateId id, const Text& text) override {
    const std::size_t index = static_cast<std::size_t>(id);
    if (states_.size() <= index) states_.resize(index + 1);
    states_[index] = text;
    refresh_all();
  }

  // Renders every text again: after the window is built, when a state changes and when the language changes.
  void refresh_all() {
    for (const Bound& bound : bound_) {
      const std::size_t state = static_cast<std::size_t>(bound.state);
      const Text& text = bound.state < 0 ? bound.text : (state < states_.size() ? states_[state] : empty_);
      NSString* value = ns(render(text));
      switch (bound.kind) {
        case Kind::Label: [(NSTextField*)bound.object setStringValue:value]; break;
        case Kind::Button: [(NSButton*)bound.object setTitle:value]; break;
        case Kind::Window: [(NSWindow*)bound.object setTitle:value]; break;
        case Kind::MenuItem: [(NSMenuItem*)bound.object setTitle:value]; break;
        case Kind::Menu: [(NSMenu*)bound.object setTitle:value]; break;
      }
    }
    const std::string active = active_language();
    const std::string stored = stored_language();
    for (const Choice& choice : choices_) {
      const bool offline = !choice.value.empty() && language_offline(choice.value);
      std::string name = render(choice.name);
      if (offline) name += render(Text::tr(" (offline)"));
      [choice.item setTitle:ns(name)];
      [choice.item setEnabled:!offline];
      if (choice.popup) {
        if (choice.value == active) [choice.popup selectItem:choice.item];
      } else {
        [choice.item setState:choice.value == stored ? NSControlStateValueOn : NSControlStateValueOff];
      }
    }
    const bool downloading = download_active();
    for (NSProgressIndicator* bar : bars_) {
      [bar setHidden:!downloading];
      if (downloading) [bar setDoubleValue:download_progress("")];
    }
  }

 private:
  struct Bound {
    Kind kind;
    id object;
    int state;
    Text text;
  };
  struct Choice {
    NSMenuItem* item;
    NSPopUpButton* popup;
    std::string value;
    Text name;
  };
  static NSString* ns(const std::string& text) { return [NSString stringWithUTF8String:text.c_str()]; }

  std::vector<Bound> bound_;
  std::vector<Choice> choices_;
  std::vector<NSProgressIndicator*> bars_;
  std::vector<Text> states_;
  Text empty_;
};

CocoaSurface g_surface;

}  // namespace

@interface ForgeTarget : NSObject <NSApplicationDelegate>
- (void)invoke:(NSButton*)sender;
- (void)chooseLanguage:(NSMenuItem*)sender;
@end

namespace {

void add_language_item(NSMenu* menu, NSPopUpButton* popup, ForgeTarget* target, const char* value, const Text& name) {
  NSMenuItem* item = [menu addItemWithTitle:@"" action:@selector(chooseLanguage:) keyEquivalent:@""];
  [item setTarget:target];
  [item setRepresentedObject:[NSString stringWithUTF8String:value]];
  g_surface.bind_language(item, popup, value, name);
}

}  // namespace
`;

// The Language menu of the menu bar (optional; the in-window dropdown is the main selector).
function languageMenu(i18n: I18nGenOptions): string {
  const items = [
    `add_language_item(languageMenu, nil, target, "", Text::tr("Auto (system language)"));`,
    ...languageChoices(i18n).map(([value, name]) => `add_language_item(languageMenu, nil, target, ${cppString(value)}, Text(${cppString(name)}));`),
  ];
  return `
    NSMenuItem* languageItem = [[NSMenuItem alloc] init];
    [menubar addItem:languageItem];
    NSMenu* languageMenu = [[NSMenu alloc] initWithTitle:@"Language"];
    [languageMenu setAutoenablesItems:NO];
    g_surface.bind_text(Kind::Menu, languageMenu, Text::tr("Language"));
${items.map((item) => `    ${item}`).join('\n')}
    [languageItem setSubmenu:languageMenu];
`;
}

function i18nUi(ir: Ir, i18n: I18nGenOptions, emitter: Emitter, width: number, height: number, cases: string): string {
  const title = ir.root.title;
  const { steps, mask, startSteps } = windowParts(ir);
  const windowTitle =
    title === undefined
      ? `[window setTitle:${objcString(ir.app.displayName ?? ir.app.name)}];`
      : title.kind === 'literal'
        ? `[window setTitle:${objcString(title.value)}];`
        : `g_surface.bind_text(Kind::Window, window, ${textExpr(ir, title)});`;
  // Not the stored texts: setting one saves it, and what is stored has not been read yet.
  const stored = new Set(savedTexts(ir, ir.root).map((state) => state.id));
  const initialStates = ir.states.filter((state) => !stored.has(state.id) && !state.program).map((state) => `    g_surface.set_state(StateId::${state.id}, ${textExpr(ir, state.initial)});\n`).join('');
  return `${I18N_SURFACE}
@implementation ForgeTarget

- (void)invoke:(NSButton*)sender {
  switch (sender.tag) {
${cases}  }
}

- (void)chooseLanguage:(NSMenuItem*)sender {
  choose_language([(NSString*)[sender representedObject] UTF8String]);
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication*)app {
  return YES;
}

@end

int forge_app::run_ui(int argc, char** argv) {
  (void)argc;
  (void)argv;
  @autoreleasepool {
    // A cached language pack is applied before the window exists, so there is no flash of English.
    set_refresh_hook([] { g_surface.refresh_all(); });
    start_gui_language();
${initialStates}
    NSApplication* app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    ForgeTarget* target = [[ForgeTarget alloc] init];
    [app setDelegate:target];

    NSMenu* menubar = [[${emitter.menuBarClass} alloc] init];
    NSMenuItem* appItem = [[NSMenuItem alloc] init];
    [menubar addItem:appItem];
    NSMenu* appMenu = [[NSMenu alloc] init];
${applicationMenu(emitter, quitItem(ir, i18n))}    [appItem setSubmenu:appMenu];
${appMenus(emitter)}${i18n.menu ? languageMenu(i18n) : ''}    [app setMainMenu:menubar];

    NSWindow* window = [[NSWindow alloc]
        initWithContentRect:NSMakeRect(0, 0, ${width}, ${height})
                  styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable${mask})
                    backing:NSBackingStoreBuffered
                      defer:NO];
    ${windowTitle}
    ${steps ? '' : `[window setContentMinSize:NSMakeSize(${width}, ${height})];`}
    [window center];
    NSView* content = [window contentView];

${emitter.lines.join('\n')}

    g_surface.refresh_all();
${startSteps}    [window makeKeyAndOrderFront:nil];
    [app activateIgnoringOtherApps:YES];
    [app run];
  }
  return 0;
}
`;
}
