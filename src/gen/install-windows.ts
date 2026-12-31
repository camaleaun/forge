// The part of ui_setup.cpp for screens that drive the installation (src/gen/install.ts): what they choose, how they are
// told what happens, and what is stored once the program is there. It runs over runtime/win_install.hpp.
import type { Ir } from '../ir/types.ts';
import { flagIndex } from './windows-flags.ts';
import { SITUATIONS } from './install.ts';
import type { Widget } from './windows-layout.ts';

const fn = (head: string, body: string[]): string => `${head} {\n${body.map((line) => `  ${line}\n`).join('')}}\n`;
const capitalized = (text: string): string => text[0].toUpperCase() + text.slice(1);
const CHOICES = { startMenu: 'start_menu', desktop: 'desktop', quickLaunch: 'quick_launch', firewall: 'firewall', deleteSettings: 'delete_settings' } as const;

const inputOf = (ir: Ir, controls: readonly Widget[]): Widget | undefined => {
  const folder = ir.states.find((state) => state.install === 'folder');
  return folder && controls.find((widget) => widget.node.kind === 'input' && widget.node.value === folder.id && !widget.gone);
};

export const isFolder = (ir: Ir, state: string): boolean => ir.states.some((other) => other.id === state && other.install === 'folder');

// `set`: the C++ that gives a state the text of the std::string `value`, which stays.
type Set = (state: string, value: string) => string;

// The functions that the screens of setup give to the setup, and the one that their buttons run.
export function installFunctions(ir: Ir, controls: readonly Widget[], options: { set: Set; synced: boolean; saves: boolean; choose?: () => string }): string[] {
  const flags = ir.flags ?? [];
  const folder = inputOf(ir, controls);
  if (flags.some((flag) => flag.install === 'firewall') && !ir.app.firewall) throw new Error("state(): install: 'firewall' needs \"firewall\": true in the \"forge\" field of package.json");
  const chosen = flags.flatMap((flag, i) => (flag.install === undefined || flag.install === 'status' ? [] : [`out.${CHOICES[flag.install]} = g_flags[${i}]${flag.install === 'firewall' ? ' ? 1 : 0' : ''};`]));
  const statuses = flags.flatMap((flag, i) => (flag.install === 'status' ? [`g_flags[${i}] = state == InstallState::${capitalized(flag.choice!.value)};`] : []));
  const error = ir.states.find((state) => state.install === 'error');
  const associating = flags.findIndex((flag) => flag.associate);
  const shows = statuses.length > 0 || error !== undefined;
  return [
    fn('InstallChoices install_choices()', [
      'InstallChoices out;',
      ...chosen,
      ...(folder ? ['wchar_t folder[1024] = L"";', `GetWindowTextW(h[${folder.control}], folder, 1024);`, 'out.folder = folder;'] : []),
      'return out;',
    ]),
    fn('void install_report([[maybe_unused]] InstallState state, [[maybe_unused]] const std::string& reason)', [
      ...statuses,
      ...(error ? ['static std::string why;', 'why = reason;', options.set(error.id, 'why')] : []),
      ...(options.synced ? ['sync_flags();'] : []),
      'layout();',
      'UpdateWindow(g_window);',
    ]),
    // Stored only once the program is installed, and against it: its autostart and what it opens name that file.
    fn('void install_apply(bool first)', [
      'if (!first) return;  // an installation that was there keeps its settings',
      ...(options.saves ? ['save_flags();'] : []),
      ...(associating >= 0 && options.choose ? [`if (g_flags[${associating}]) ${options.choose()}`] : []),
    ]),
    `constexpr InstallScreens kInstallScreens = {install_choices, install_report, install_apply, ${shows}};\n`,
    fn('void run_install(bool finishing)', [
      'bool just_open = false;',
      'if (!install_run(g_window, finishing, just_open)) return;',
      'g_answer = just_open ? SetupAnswer::JustOpen : SetupAnswer::Finish;',
      'PostMessageW(g_window, WM_CLOSE, 0, 0);',
    ]),
  ];
}

// The pages the situations open on, and what tells the setup which have one.
export function installSteps(ir: Ir): { table: string; situations: number } {
  const steps = ir.root.children.find((child) => child.kind === 'steps')?.children ?? [];
  const pages = SITUATIONS.map((situation) => Math.max(0, steps.findIndex((step) => step.for === situation)));
  const situations = SITUATIONS.reduce((bits, situation, i) => (steps.some((step) => step.for === situation) ? bits | (1 << i) : bits), 0);
  return { table: `constexpr unsigned char kSteps[5] = {${pages.join(', ')}};`, situations };
}

// What the window holds from the start: the version that is there and the usual folder.
export function installStart(ir: Ir, controls: readonly Widget[], set: Set): string[] {
  const version = ir.states.find((state) => state.install === 'installedVersion');
  const folder = inputOf(ir, controls);
  return [
    'install_window(g_window);',
    ...(version ? ['static std::string version;', 'version = install_version();', set(version.id, 'version')] : []),
    ...(folder ? [`SetWindowTextW(h[${folder.control}], install_folder_default().c_str());`] : []),
  ];
}
