// Splits a command line into its simple commands, for bash, zsh, cmd.exe and PowerShell alike.
// It does not run or expand anything: it only has to be good enough to see what would be deleted.

/**
 * @typedef {{ text: string, quoted: boolean, opaque: boolean }} Word `opaque` has a part only the shell knows.
 * @typedef {{ words: Word[], writes: Word[], raw: string, piped: boolean }} Command
 */

/** @returns {Command[]} */
export function commands(line, windows = false) {
  const out = [];
  /** Commands inside `$(…)` and backticks, which run too. */
  const inner = [];
  let words = [];
  let writes = [];
  let word = null;
  let redirect = false;
  let piped = false;
  let start = 0;
  const escape = windows ? '`' : '\\';

  const add = (text, quoted = false) => {
    word ??= { text: '', quoted: false, opaque: false };
    word.text += text;
    if (quoted) word.quoted = true;
  };
  const endWord = () => {
    if (!word) return;
    (redirect ? writes : words).push(word);
    redirect = false;
    word = null;
  };
  const endCommand = (end, pipe) => {
    endWord();
    redirect = false;
    if (words.length > 0 || writes.length > 0) out.push({ words, writes, raw: line.slice(start, end).trim(), piped });
    words = [];
    writes = [];
    piped = pipe;
  };
  /** Text up to the bracket that closes the one just opened. */
  const enclosed = (from, open, close) => {
    let depth = 1;
    let i = from;
    for (; i < line.length; i++) {
      if (line[i] === '\\' && !windows) i++;
      else if (line[i] === open) depth++;
      else if (line[i] === close && --depth === 0) break;
    }
    return i;
  };
  const substitution = (i) => {
    const end = enclosed(i + 2, '(', ')');
    inner.push(line.slice(i + 2, end));
    add(line.slice(i, end + 1));
    word.opaque = true;
    return end;
  };

  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const next = line[i + 1];
    if (c === escape && next !== undefined) {
      if (next === '\r' || next === '\n') {
        if (next === '\r' && line[i + 2] === '\n') i++;
      } else {
        add(next);
      }
      i++;
    } else if (c === "'") {
      const end = line.indexOf("'", i + 1);
      const stop = end < 0 ? line.length : end;
      add(line.slice(i + 1, stop), true);
      i = stop;
    } else if (c === '"') {
      add('', true);
      for (i++; i < line.length && line[i] !== '"'; i++) {
        if (line[i] === escape && i + 1 < line.length) add(line[++i]);
        else if (line[i] === '$' && line[i + 1] === '(') i = substitution(i);
        else if (line[i] === '`' && !windows) {
          const end = enclosed(i + 1, '\0', '`');
          inner.push(line.slice(i + 1, end));
          add(line.slice(i, end + 1));
          word.opaque = true;
          i = end;
        } else add(line[i]);
      }
    } else if (c === '$' && next === '(') {
      i = substitution(i);
    } else if (c === '`') {
      const end = enclosed(i + 1, '\0', '`');
      inner.push(line.slice(i + 1, end));
      add(line.slice(i, end + 1));
      word.opaque = true;
      i = end;
    } else if (c === '>') {
      // `2>&1` and `>&2` only join outputs; `>>` adds to the file without losing anything.
      if (word && /^[0-9*&]$/.test(word.text)) word = null;
      endWord();
      if (next === '&') {
        i++;
        while (/[0-9-]/.test(line[i + 1] ?? '')) i++;
      } else if (next === '>') {
        i++;
        redirect = false;
        // The file name that follows is not an argument, nor is it lost.
        while (line[i + 1] === ' ') i++;
        while (line[i + 1] !== undefined && !/[\s;|&]/.test(line[i + 1])) i++;
      } else {
        if (next === '|') i++;
        redirect = true;
      }
    } else if (c === '\n' || c === ';') {
      endCommand(i, false);
      start = i + 1;
    } else if (c === '|' || c === '&') {
      const double = next === c;
      // A leading `&` is PowerShell's call operator; a trailing one sends to the background.
      endCommand(i, c === '|' && !double);
      if (double) i++;
      start = i + 1;
    } else if (c === '(' || c === ')' || ((c === '{' || c === '}') && !word)) {
      endCommand(i, false);
      start = i + 1;
    } else if (c === '#' && !word) {
      const end = line.indexOf('\n', i);
      i = end < 0 ? line.length : end - 1;
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      add(c);
    }
  }
  endCommand(line.length, false);
  for (const text of inner) out.push(...commands(text, windows));
  return out;
}
