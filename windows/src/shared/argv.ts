/** Splits a command line on spaces, keeping "quoted parts" together. Backslashes stay as they are (Windows paths). */
export function splitArgs(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  let has = false;
  for (const ch of line) {
    if (ch === '"') {
      quoted = !quoted;
      has = true;
    } else if (/\s/.test(ch) && !quoted) {
      if (has) out.push(current);
      current = '';
      has = false;
    } else {
      current += ch;
      has = true;
    }
  }
  if (has) out.push(current);
  return out;
}

/** The reverse of splitArgs, for showing a saved command in a text field. */
export function joinArgs(args: string[]): string {
  return args.map((a) => (a === '' || /[\s"]/.test(a) ? `"${a.replace(/"/g, '')}"` : a)).join(' ');
}
