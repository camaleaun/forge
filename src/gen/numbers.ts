// <input> of a number in a range: g_number holds the last good value, by the flag that says the field is wrong.
import type { Ir } from '../ir/types.ts';

export const hasNumbers = (ir: Ir): boolean => ir.flags?.some((flag) => flag.number !== undefined) === true;

export function numberTables(ir: Ir): string {
  if (!hasNumbers(ir)) return '';
  const n = ir.flags!.length;
  const column = (pick: (number: { initial: number; min: number; max: number }) => number) => ir.flags!.map((flag) => (flag.number ? pick(flag.number) : 0)).join(', ');
  return `long g_number[${n}] = {${column((x) => x.initial)}};
const long g_min[${n}] = {${column((x) => x.min)}}, g_max[${n}] = {${column((x) => x.max)}};

// Digits only, and in the range of this number.
bool read_number(const char* text, int at, long* out) {
  long long value = 0;
  int digits = 0;
  for (; *text >= '0' && *text <= '9' && digits <= 10; ++text, ++digits) value = value * 10 + (*text - '0');
  if (*text != '\\0' || digits == 0 || digits > 10 || value < g_min[at] || value > g_max[at]) return false;
  *out = static_cast<long>(value);
  return true;
}

`;
}
