// The <radio> of a choice share one value: which flags belong together, and turning one on alone.
import type { Ir } from '../ir/types.ts';

// Whether anything in a window is visible={…}.
export const shows = (node: Ir['root']): boolean => node.visibleBy !== undefined || node.children.some(shows);

export const hasChoices = (ir: Ir): boolean => ir.flags?.some((flag) => flag.choice !== undefined) === true;

const groupsOf = (ir: Ir): string[] => [...new Set((ir.flags ?? []).flatMap((flag) => (flag.choice ? [flag.choice.group] : [])))];

export const choiceNumbers = (ir: Ir): number[] => groupsOf(ir).map((_, i) => i + 1);
export const choiceNumber = (ir: Ir, flag: number): number => groupsOf(ir).indexOf(ir.flags![flag].choice!.group) + 1;

// g_choice numbers the choices from 1; 0 is a flag of its own (a checkbox). Nothing when there is no choice.
export function choiceTable(ir: Ir): string {
  if (!hasChoices(ir)) return '';
  const groups = groupsOf(ir);
  const table = ir.flags!.map((flag) => (flag.choice ? groups.indexOf(flag.choice.group) + 1 : 0));
  return `const int g_choice[${table.length}] = {${table.join(', ')}};

void choose_flag(int flag) {
  for (int i = 0; i < ${table.length}; ++i) {
    if (g_choice[i] == g_choice[flag]) g_flags[i] = i == flag;
  }
}

`;
}
