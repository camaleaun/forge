import { languageName } from '../i18n/names.ts';
import { textOf } from '../ir/text.ts';
import { plainText } from '../i18n/mnemonic.ts';
import type { Ir, Node, Style, TextValue, MessageText } from '../ir/types.ts';
import { iconSvg } from './icon-svg.ts';
import { BUTTON_ICON_SIZE, ICON_SIZE, followSides } from '../gen/layout.ts';
import { CLIENT_SOURCE, forgeMarkText } from './i18n-client.ts';
import { PHYSICAL_UNSET } from '../css/logical.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** JSON that is safe inside <script>: no `<`, `>`, `&` or line separators can appear in it. */
const safeJson = (value: unknown): string =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

const UNITLESS = new Set(['flex', 'fontWeight']);
const KEYWORDS: Record<string, string> = {
  start: 'flex-start', end: 'flex-end', between: 'space-between', around: 'space-around', evenly: 'space-evenly',
};
const SAFE_VALUE = /^[#\w .%,()-]+$/;

const cssName = (key: string): string => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

// `start` and `end` of align-items and justify-content are flex-start and flex-end; text-align has them as they are.
const FLEX_ALIGNMENT = new Set(['alignItems', 'justifyContent']);

// The system colors, as CSS names them.
const CSS_COLORS: Record<string, string> = { window: 'light-dark(#f0f0f0,#202020)', field: 'light-dark(#fff,#2b2b2b)', text: 'CanvasText', 'muted-text': 'GrayText', line: 'color-mix(in srgb, CanvasText 20%, transparent)' };

function cssValue(key: string, value: string | number | number[]): string | undefined {
  if (typeof value === 'string' && value.startsWith('system:')) return CSS_COLORS[value.slice(7)];
  let out: string;
  if (Array.isArray(value)) out = value.map((n) => `${n}px`).join(' ');
  else if (typeof value === 'number') out = UNITLESS.has(key) ? String(value) : `${value}px`;
  else out = (FLEX_ALIGNMENT.has(key) ? KEYWORDS[value] : undefined) ?? value;
  return SAFE_VALUE.test(out) ? out : undefined;
}

// The preview is plain HTML in the browser: the app window's own size (width, height, flex) is ignored and
// the root fills the whole page, so @media and the layout follow the real viewport.
const WINDOW_IGNORED = new Set(['width', 'height', 'flex']);

function styleAttr(kind: Node['kind'], style: Style): string {
  const decls: string[] = [];
  if (kind === 'window' || kind === 'view' || kind === 'step' || kind === 'group') {
    decls.push('display:flex');
    if (style.flexDirection === undefined) decls.push('flex-direction:column');
  }
  if (kind === 'step') decls.push('flex:1 1 auto');
  decls.push(...declarations(kind, style));
  if (kind === 'window') decls.push('width:100%', 'min-height:100vh', 'box-sizing:border-box');
  return decls.length ? ` style="${esc(decls.join(';'))}"` : '';
}

const SIDES = ['top', 'right', 'bottom', 'left'];
// The specificity of an id alone, so that source order decides against the @media rules.
const RTL = ':where([dir="rtl"])';
const LTR = ':where(html:not([dir="rtl"]))';

// Declarations for the entries of a style that are valid CSS; the app window's own size is dropped.
function declarations(kind: Node['kind'], style: Style, suffix = ''): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined || !/^[a-zA-Z]+$/.test(key) || key === 'paddingRtl' || (kind === 'window' && WINDOW_IGNORED.has(key))) continue;
    // A variant may set some sides of the padding only.
    if (key === 'padding' && Array.isArray(value) && value.includes(PHYSICAL_UNSET)) {
      SIDES.forEach((side, i) => {
        if (value[i] !== PHYSICAL_UNSET) out.push(`padding-${side}:${value[i]}px${suffix}`);
      });
      continue;
    }
    const css = cssValue(key, value);
    if (css !== undefined) out.push(`${cssName(key)}:${css}${suffix}`);
  }
  return out;
}

const QUERY_FEATURES = [['minWidth', 'min-width'], ['maxWidth', 'max-width'], ['minHeight', 'min-height'], ['maxHeight', 'max-height']] as const;

// @media variants as real CSS: the browser's viewport drives them. The base style is inline, so they use !important;
// they keep their order, so a later variant still wins over an earlier one. A padding that differs in a right-to-left
// window is a rule for dir=rtl, repeated after each variant that sets padding.
function mediaCss(node: Node): string {
  const selector = node.kind === 'select' ? '#forge-lang' : `#${node.id}`;
  const mirrored = [node.style, ...(node.variants ?? []).map((variant) => variant.style)].some((style) => style.paddingRtl !== undefined);
  const rtlRule = (style: Style): string =>
    mirrored && style.padding !== undefined ? `${RTL} ${selector}{${declarations(node.kind, { padding: style.paddingRtl ?? style.padding }, '!important').join(';')}}` : '';
  const own = (node.variants ?? []).flatMap((variant) => {
    const style = node.kind === 'icon' ? followSides(variant.style, node.style) : variant.style;
    // In a box whose padding depends on the direction, each direction has its own padding rule.
    const decls = declarations(node.kind, mirrored ? { ...style, padding: undefined } : style, '!important');
    const ltr = mirrored && style.padding !== undefined ? `${LTR} ${selector}{${declarations(node.kind, { padding: style.padding }, '!important').join(';')}}` : '';
    const query = QUERY_FEATURES.filter(([key]) => variant.query[key] !== undefined).map(([key, name]) => `(${name}:${variant.query[key]}px)`);
    const rtl = rtlRule(variant.style);
    const block = (rule: string) => `@media ${query.join(' and ')}{${rule}}`;
    return [decls.length === 0 ? '' : block(`${selector}{${decls.join(';')}}`), ltr === '' ? '' : block(ltr), rtl === '' ? '' : block(rtl)];
  });
  return rtlRule(node.style) + own.join('') + node.children.map(mediaCss).join('');
}

function languageOptions(languages: string[], auto: boolean): string {
  return (auto ? ['<option value="auto">Auto</option>'] : [])
    .concat('<option value="en">English</option>', languages.map((tag) => `<option value="${esc(tag)}">${esc(languageName(tag))}</option>`))
    .join('');
}

function hasSteps(node: Node): boolean {
  return node.kind === 'steps' || node.children.some(hasSteps);
}

function hasSelect(node: Node): boolean {
  return node.kind === 'select' || node.children.some(hasSelect);
}

/** Collects the message texts the script re-renders; the index in the list is the data-msg-key. */
type Texts = TextValue[];

// The size an icon has without CSS (see layoutOf): the side that is set, for both.
function iconSize(style: Style): [number, number] {
  const width = typeof style.width === 'number' ? style.width : undefined;
  const height = typeof style.height === 'number' ? style.height : undefined;
  return [width ?? height ?? ICON_SIZE, height ?? width ?? ICON_SIZE];
}

function msgKey(value: TextValue, texts: Texts): string {
  if (value.kind !== 'message') return '';
  texts.push(value);
  return ` data-msg-key="${texts.length - 1}"`;
}

type Page = { ir: Ir; texts: Texts; languages: string[]; gradients: { next: number } };

// enabled={…}: the flag a control depends on, disabled from the start when it is off.
function enabledBy(ir: Ir, node: Node): string {
  if (node.enabledBy === undefined) return '';
  const on = ir.flags!.find((flag) => flag.id === node.enabledBy)!.initial;
  return ` data-enabled="${esc(node.enabledBy)}"${on ? '' : ' disabled'}`;
}

function renderNode(node: Node, page: Page, hiddenStep = false): string {
  const { ir, texts, languages } = page;
  // The preview downloads nothing, so what shows only after a failure stays hidden.
  const attrs = ` id="${esc(node.id)}"` + (node.classes.length ? ` class="${esc(node.classes.join(' '))}"` : '') + (node.visibleBy === undefined ? '' : ` data-visible="${esc(node.visibleBy)}"${ir.flags!.find((flag) => flag.id === node.visibleBy)!.initial ? '' : ' hidden'}`) + (node.when ? ` data-${node.when} hidden` : '');
  let text = '';
  let bound = '';
  if (node.content && node.content.kind !== 'state') {
    bound = msgKey(node.content, texts);
    // A button shows its shortcut letter underlined.
    if (node.kind === 'button' && node.content.kind === 'message') {
      text = esc(markedText(node.content)).replace(/\u0001(.+?)\u0002/u, '<u>$1</u>');
      bound += ' data-mnemonic';
    } else text = esc(shown(node.content));
  }
  else if (node.content?.kind === 'state') {
    const stateId = node.content.state;
    bound = ` data-state="${esc(stateId)}"`;
    const initial = ir.states.find((s) => s.id === stateId)?.initial;
    text = esc(initial ? shown(initial) : '');
  }
  const style = styleAttr(node.kind, node.style);
  const children = node.children.map((child, index) => renderNode(child, page, node.kind === 'steps' && index > 0)).join('');
  switch (node.kind) {
    case 'icon':
      return iconSvg(ir.icons![node.icon!], attrs + style, iconSize(node.style), page.gradients);
    case 'steps':
      return `<div${attrs} style="display:contents">${children}</div>`;
    case 'step':
      return `<div${attrs} data-step="${esc(node.id)}"${hiddenStep ? ' hidden' : ''}${style}>${children}</div>`;
    case 'text':
      return `<div${attrs}${bound}${style}>${text}</div>`;
    case 'select': {
      // The language dropdown: English plus one option per available pack; the script wires it up by id.
      const options = languageOptions(languages, false);
      return `<select id="forge-lang"${node.classes.length ? ` class="${esc(node.classes.join(' '))}"` : ''}${style}>${options}</select>`;
    }
    case 'progress': {
      // value/max like HTML; no value attribute = indeterminate. A language-download bar starts hidden and the script shows it.
      const { value, max = 1, source } = node.progress ?? {};
      const extra = (value !== undefined ? ` value="${value}"` : '') + ` max="${max}"`;
      const bound = source === 'language-download' ? ' data-source="language-download" hidden' : '';
      return `<progress${attrs}${bound}${extra}${style}></progress>`;
    }
    case 'group':
      return `<fieldset${attrs}${style}><legend${msgKey(node.title!, texts)}>${esc(shown(node.title!))}</legend>${children}</fieldset>`;
    case 'input': {
      if (node.number !== undefined) {
        const { save, number } = ir.flags!.find((flag) => flag.id === node.number)!;
        return `<input type="text" inputmode="numeric"${attrs} data-number="${esc(node.number)}" data-min="${number!.min}" data-max="${number!.max}"${save === undefined ? '' : ` data-save="${esc(save)}"`} value="${number!.initial}"${enabledBy(ir, node)}${style}>`;
      }
      const initial = ir.states.find((s) => s.id === node.value)!.initial;
      return `<input type="text"${attrs} data-field="${esc(node.value!)}"${enabledBy(ir, node)} value="${esc(shown(initial))}"${style}>`;
    }
    case 'checkbox':
    case 'radio': {
      const { initial, save, choice } = ir.flags!.find((flag) => flag.id === node.checked)!;
      const type = choice ? `type="radio" name="${esc(choice.group)}"` : 'type="checkbox"';
      const value = choice ? ` data-value="${esc(choice.value)}"` : '';
      return `<label${attrs}${style}><input ${type} data-flag="${esc(node.checked!)}"${value}${save === undefined ? '' : ` data-save="${esc(save)}"`}${enabledBy(ir, node)}${initial ? ' checked' : ''}> <span${bound}>${text}</span></label>`;
    }
    case 'button': {
      if (node.link !== undefined) return `<a${attrs} href="${esc(node.link)}" target="_blank" rel="noopener noreferrer"${bound}${style}>${text}</a>`;
      const click = node.on?.click ? ` data-click="${esc(node.on.click)}"` : '';
      const waits = node.disabledDuringDownload ? ' data-waits-download' : '';
      const marks = (node.primary ? ' data-primary' : '') + (node.cancel ? ' data-cancel' : '') + enabledBy(ir, node);
      if (node.icon === undefined) return `<button type="button"${attrs}${bound}${click}${waits}${marks}${style}>${text}</button>`;
      // The text has an element of its own: the script replaces the content of what is bound.
      const icon = iconSvg(ir.icons![node.icon], '', [BUTTON_ICON_SIZE, BUTTON_ICON_SIZE], page.gradients);
      const label = text === '' && bound === '' ? '' : `<span${bound}>${text}</span>`;
      return `<button type="button"${attrs}${click}${waits}${marks} data-icon-button${style}>${icon}${label}</button>`;
    }
    default:
      return `<div${attrs}${style}>${children}</div>`;
  }
}

const RELOAD = `try{new EventSource('/events').onmessage=function(e){if(e.data==='reload')location.reload();};}catch(e){}`;

// Light and dark follow the system, or ?theme=light|dark; the app's own CSS colours are left as authored.
const CSS = `:root{color-scheme:light dark}
progress[hidden]{display:none}
button[data-icon-button]{display:inline-flex;align-items:center;justify-content:center;gap:6px}
svg{flex-shrink:0}
button[data-primary]{outline:2px solid #0a84ff;outline-offset:-1px}
[data-step][hidden]{display:none!important}\n[data-visible][hidden]{display:none!important}
[data-language-failed][hidden]{display:none!important}
[data-language-downloading][hidden]{display:none!important}
#forge-notice{padding:8px 16px;font-size:13px;background:#fff3cd;color:#533f03}
body{margin:0;padding:0;font-family:system-ui,sans-serif;background:light-dark(#f0f0f0,#202020);color:light-dark(#222,#f2f2f7)}
h1.forge-errors{color:light-dark(#b00020,#ff6b81)}
#forge-tools{padding:16px;font-size:13px}
#forge-cli{max-width:480px}
#forge-cli button{margin:0 8px 8px 0}
#forge-cli-out{white-space:pre-wrap;font-family:ui-monospace,monospace;background:light-dark(#111,#000);color:light-dark(#8f8,#9f9);padding:8px;min-height:1em}`;

const APP_SCRIPT = `(function(){
${CLIENT_SOURCE}
var data=JSON.parse(document.getElementById('forge-ir').textContent);
var theme=/[?&]theme=(light|dark)(&|$)/.exec(typeof location!=='undefined'&&location.search?location.search:'');
if(theme&&document.documentElement&&document.documentElement.style)document.documentElement.style.colorScheme=theme[1];
var texts=data.texts||[];
var languages=data.languages||[];
var handlers={};
data.handlers.forEach(function(h){handlers[h.id]=h;});
var values={};
data.states.forEach(function(s){values[s.id]=s.initial;});
var pack=null;
var active='en';
var request=0;
function tr(v,marks){
  var read=marks?forgeMarkText:forgePlainText;
  if(v.kind!=='message')return v.value;
  var args=v.args||[];
  var entry=pack&&pack.entries[(v.context||'')+'\\u0004'+v.text];
  if(entry){
    var i=v.plural!==undefined&&pack.plural?pack.plural(v.count===undefined?1:v.count):0;
    var form=entry[i]!==undefined?entry[i]:entry[0];
    if(form)return forgeFormat(read(form),args,forgeIsRtl(active));
  }
  return forgeFormat(read(v.plural!==undefined&&v.count!==1?v.plural:v.text),args,forgeIsRtl(active));
}
function all(selector){return document.querySelectorAll(selector);}
function renderState(id){
  var els=all('[data-state="'+id+'"]');
  for(var i=0;i<els.length;i++)els[i].textContent=tr(values[id]);
  var fields=all('[data-field="'+id+'"]');
  for(var j=0;j<fields.length;j++)if(fields[j].value!==tr(values[id]))fields[j].value=tr(values[id]);
}
// A button's text, with its shortcut letter in a <u>.
function setText(el,t){
  if(el.getAttribute('data-mnemonic')===null){el.textContent=tr(t);return;}
  var parts=tr(t,true).split(/[\\u0001\\u0002]/);
  el.textContent=parts[0];
  if(parts.length<3)return;
  var letter=document.createElement('u');
  letter.textContent=parts[1];
  el.appendChild(letter);
  el.appendChild(document.createTextNode(parts.slice(2).join('')));
}
function render(){
  var page=document.documentElement;
  if(page){page.lang=active;page.dir=forgeIsRtl(active)?'rtl':'ltr';}
  var els=all('[data-msg-key]');
  for(var i=0;i<els.length;i++){var t=texts[Number(els[i].getAttribute('data-msg-key'))];if(t)setText(els[i],t);}
  for(var id in values)renderState(id);
  renderTitle();
}
function renderTitle(){
  var steps=data.root.children.filter(function(c){return c.kind==='steps';})[0];
  var title=(steps&&steps.children[current]&&steps.children[current].title)||data.root.title;
  if(title)document.title=tr(title);
}
// <steps>: only the current step shows; next, back, goTo and quit move between them (the preview ignores step sizes).
var current=0;
// ?all shows every screen at once, each in the size of its window, to look them over.
function showAll(){
  if(!/[?&]all([=&]|$)/.test(typeof location!=='undefined'&&location.search?location.search:''))return;
  var group=data.root.children.filter(function(c){return c.kind==='steps';})[0];
  var steps=all('[data-step]');
  if(!group)return;
  for(var i=0;i<steps.length;i++){
    var node=group.children[i];
    var size=node.step||{};
    steps[i].hidden=false;
    steps[i].style.flex='none';
    steps[i].style.width=(size.width||data.root.style.width)+'px';
    steps[i].style.height=(size.height||data.root.style.height)+'px';
    steps[i].style.overflow='hidden';
    steps[i].style.outline='1px solid #8888';
    steps[i].style.margin='0 0 12px';
    steps[i].title=node.id;
  }
}
function showStep(to){
  var steps=all('[data-step]');
  if(!steps.length)return;
  var at=current;
  if(to==='next')at=Math.min(steps.length-1,current+1);
  else if(to==='back')at=Math.max(0,current-1);
  else if(to&&to.step){for(var i=0;i<steps.length;i++)if(steps[i].getAttribute('data-step')===to.step)at=i;}
  else if(to===0)at=0;
  current=at;
  for(var j=0;j<steps.length;j++)steps[j].hidden=j!==current;
  renderTitle();
}
// Enter fires the primary button and Escape the cancel button of the visible step (a disabled button does nothing).
function pressKey(name){
  var found=all('['+name+']').filter(function(b){return !b.disabled&&!(b.closest&&b.closest('[data-step][hidden]'));})[0];
  if(found)found.click();
  return !!found;
}
if(document.addEventListener)document.addEventListener('keydown',function(e){
  var tag=e.target&&e.target.tagName;
  if(tag==='TEXTAREA'||tag==='SELECT'||e.defaultPrevented)return;
  if(e.key==='Enter'&&tag!=='BUTTON'&&pressKey('data-primary'))e.preventDefault();
  else if(e.key==='Escape'&&pressKey('data-cancel'))e.preventDefault();
});
function notice(show){var n=document.getElementById('forge-notice');if(n)n.hidden=!show;}
function run(id){
  var printed=[];
  var h=handlers[id];
  if(!h)return printed;
  notice(false);
  h.effects.forEach(function(e){
    if(e.op==='go'){showStep(e.to);return;}
    if(e.op==='quit'){showStep(0);notice(true);return;}
    if(e.op==='language')return;
    if(e.op!=='set')return;
    values[e.state]=e.value;
    renderState(e.state);
    printed.push(tr(e.value));
  });
  return printed;
}
var out=document.getElementById('forge-cli-out');
var lines=[];
function on(selector,attr,show){
  var els=all(selector);
  for(var i=0;i<els.length;i++)(function(el){
    el.addEventListener('click',function(){
      var printed=run(el.getAttribute(attr));
      if(show&&out){lines.push(el.getAttribute('data-command')+': '+printed.join(' | '));out.textContent=lines.join('\\n');}
    });
  })(els[i]);
}
on('[data-click]','data-click',false);
on('[data-command]','data-handler',true);
function follow(id,on){
  var enabled=all('[data-enabled="'+id+'"]');
  for(var k=0;k<enabled.length;k++)enabled[k].disabled=!on;
  var visible=all('[data-visible="'+id+'"]');
  for(var v=0;v<visible.length;v++)visible[v].hidden=!on;
}
// A box changes its state: the other boxes of that state and what it enables follow.
function flags(){
  var boxes=all('[data-flag]');
  for(var i=0;i<boxes.length;i++)(function(box){
    var save=box.getAttribute('data-save');
    var value=box.getAttribute('data-value');
    try{var kept=save&&localStorage.getItem('forge-save-'+save);if(kept&&value&&!all('input[name="'+box.name+'"][data-value="'+kept+'"]').length)kept=null;if(kept)box.checked=kept===(value||'true');}catch(e){}
    if(save)follow(box.getAttribute('data-flag'),box.checked);
    box.addEventListener('change',function(){
      var id=box.getAttribute('data-flag');
      try{if(save)localStorage.setItem('forge-save-'+save,value||String(box.checked));}catch(e){}
      var same=all('[data-flag="'+id+'"]');
      for(var j=0;j<same.length;j++)same[j].checked=box.checked;
      follow(id,box.checked);
      // The radio that was on gets no event of its own: what depends on it follows here.
      if(value){var others=all('input[name="'+box.name+'"]');for(var k=0;k<others.length;k++)follow(others[k].getAttribute('data-flag'),others[k].checked);}
    });
  })(boxes[i]);
}
flags();
// A number is kept while it is in its range; leaving its field with anything else shows what depends on that.
function numbers(){
  var fields=all('[data-number]');
  for(var i=0;i<fields.length;i++)(function(field){
    var id=field.getAttribute('data-number');
    var save=field.getAttribute('data-save');
    var good=function(){var text=field.value;return /^[0-9]{1,10}$/.test(text)&&+text>=+field.getAttribute('data-min')&&+text<=+field.getAttribute('data-max');};
    try{var kept=save&&localStorage.getItem('forge-save-'+save);if(kept){var was=field.value;field.value=kept;if(!good())field.value=was;}}catch(e){}
    field.addEventListener('input',function(){if(good())follow(id,false);});
    field.addEventListener('change',function(){
      try{if(save&&good())localStorage.setItem('forge-save-'+save,field.value);}catch(e){}
      follow(id,!good());
    });
  })(fields[i]);
}
numbers();
// The page stores at once, so anything changed in a window is what an Apply button waits for.
function waiting(){
  var mark=all('[data-unsaved]')[0];
  if(!mark)return;
  var changed=function(){follow(mark.getAttribute('data-unsaved'),true);};
  document.addEventListener('change',changed);
  document.addEventListener('input',changed);
}
waiting();
// Typing in a field changes its state.
function fields(){
  var inputs=all('[data-field]');
  for(var i=0;i<inputs.length;i++)(function(input){
    input.addEventListener('input',function(){
      var id=input.getAttribute('data-field');
      values[id]={kind:'literal',value:input.value};
      renderState(id);
    });
  })(inputs[i]);
}
fields();
showAll();
function stored(){try{return localStorage.getItem('forge-lang');}catch(e){return null;}}
function queryLang(){
  var m=/[?&]lang=([^&]*)/.exec(typeof location!=='undefined'&&location.search?location.search:'');
  if(!m)return null;
  try{return decodeURIComponent(m[1]);}catch(e){return null;}
}
function resolve(choice){
  if(choice&&choice!=='auto')return choice==='en'?'en':forgePickLocale([choice],languages);
  var preferred=typeof navigator!=='undefined'?(navigator.languages||(navigator.language?[navigator.language]:[])):[];
  return forgePickLocale(Array.prototype.slice.call(preferred),languages);
}
// The <progress source="language-download"> bars: shown while a pack downloads, hidden otherwise.
// value is null while the total size is unknown (indeterminate), else 0..1.
function bars(show,value){
  var els=all('[data-source="language-download"]');
  for(var i=0;i<els.length;i++){
    els[i].hidden=!show;
    if(show&&value!==null&&value!==undefined)els[i].value=value;
    else els[i].removeAttribute('value');
  }
  var fetching=all('[data-language-downloading]');
  for(var j=0;j<fetching.length;j++)fetching[j].hidden=!show;
  var waiting=all('[data-waits-download]');
  for(var k=0;k<waiting.length;k++)waiting[k].disabled=show;
}
// Reads the response as text; with a Content-Length and a streaming body the bars follow the bytes received.
function download(r,mine){
  var total=r.headers&&r.headers.get?Number(r.headers.get('Content-Length')):0;
  if(!total||!r.body||!r.body.getReader||typeof TextDecoder==='undefined')return r.text();
  var reader=r.body.getReader();
  var parts=[];
  var got=0;
  function next(){
    return reader.read().then(function(step){
      if(step.done){
        var all_=new Uint8Array(got);var at=0;
        parts.forEach(function(p){all_.set(p,at);at+=p.length;});
        return new TextDecoder().decode(all_);
      }
      parts.push(step.value);got+=step.value.length;
      if(mine===request)bars(true,Math.min(1,got/total));
      return next();
    });
  }
  return next();
}
function apply(choice){
  var tag=resolve(choice);
  var mine=++request;
  if(tag==='en'||typeof fetch==='undefined'){bars(false);pack=null;active='en';render();return;}
  bars(true,null);
  fetch('lang/'+encodeURIComponent(tag)+'.lang',{credentials:'same-origin'}).then(function(r){
    if(!r.ok)throw new Error('no pack');
    return download(r,mine);
  }).then(function(text){
    if(mine!==request)return;
    bars(false);
    pack=forgeParseLang(text);active=tag;render();
  }).catch(function(){
    if(mine!==request)return;
    bars(false);
    pack=null;active='en';render();
  });
}
var select=document.getElementById('forge-lang');
var initial=queryLang()||stored()||'auto';
if(select){
  select.value=select.getAttribute('data-auto')?initial:resolve(initial);
  select.addEventListener('change',function(){
    try{localStorage.setItem('forge-lang',select.value);}catch(e){}
    apply(select.value);
  });
}
if(languages.length)apply(initial);
${RELOAD}
})();`;

function markedText(value: MessageText): string {
  return textOf({ ...value, text: forgeMarkText(value.text), ...(value.plural === undefined ? {} : { plural: forgeMarkText(value.plural) }) });
}

// The English text as the preview shows it: the "&" of a translatable text only marks a shortcut letter.
function shown(value: TextValue): string {
  if (value.kind === 'literal') return value.value;
  return textOf({ ...value, text: plainText(value.text), ...(value.plural === undefined ? {} : { plural: plainText(value.plural) }) });
}

function document_(title: string, body: string, script: string, extra = ''): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${esc(title)}</title><style>${CSS}</style></head>
<body>${body}${extra}<script>${script}</script></body></html>
`;
}

export function renderPage(app: Ir, options: { languages?: string[]; setup?: boolean; window?: string } = {}): string {
  // The setup screens are a window of their own: the preview shows them in place of the app.
  const own = app.windows?.find((window) => window.name === options.window)?.root;
  const ir: Ir = own ? { ...app, root: own, setup: undefined } : options.setup && app.setup ? { ...app, root: app.setup, setup: undefined } : app;
  const languages = options.languages ?? [];
  const texts: Texts = [];
  const card = renderNode(ir.root, { ir, texts, languages, gradients: { next: 0 } });
  const apply = own ? ir.flags?.find((flag) => flag.unsaved) : undefined;
  const mark = apply ? `<span hidden data-unsaved="${esc(apply.id)}"></span>` : '';
  const cli = ir.commands.length
    ? `<section id="forge-cli"><strong>CLI</strong><p>${ir.commands
        .map(
          (c) =>
            `<button type="button" data-command="${esc(c.flag)}" data-handler="${esc(c.handler)}">${esc(c.flag)}</button> <span${msgKey(c.description, texts)}>${esc(shown(c.description))}</span><br>`,
        )
        .join('')}</p><div id="forge-cli-out"></div></section>`
    : '';
  const select =
    languages.length && !hasSelect(ir.root)
      ? `<p><select id="forge-lang" data-auto="1" aria-label="Language">${languageOptions(languages, true)}</select></p>`
      : '';
  // The app is the page; the language picker and the CLI panel sit below it and never shrink it.
  const tools = select || cli ? `<div id="forge-tools">${select}${cli}</div>` : '';
  const media = mediaCss(ir.root);
  const notice = hasSteps(ir.root) ? '<div id="forge-notice" hidden>The app would quit here. The preview goes back to the first step.</div>' : '';
  const body = `${media ? `<style id="forge-media">${media}</style>` : ''}${card}${mark}${notice}${tools}`;
  const json = `<script type="application/json" id="forge-ir">${safeJson({ ...ir, icons: undefined, languages, texts })}</script>`;
  const first = ir.root.children.find((child) => child.kind === 'steps')?.children[0]?.title ?? ir.root.title;
  return document_(first ? shown(first) : ir.app.name, body + json, APP_SCRIPT);
}

export function renderErrorPage(errors: string[]): string {
  const items = errors.map((e) => `<li><code>${esc(e)}</code></li>`).join('');
  const body = `<h1 class="forge-errors">Build errors</h1><ul>${items}</ul>`;
  return document_('forge: errors', body, RELOAD);
}
