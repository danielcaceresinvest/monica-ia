// Writes out what a voice would misread: "12,50 €" becomes "doce euros con cincuenta". The subtitles keep
// the original. Kept in step with Sources/VOLMVoiceCore/SpokenText.swift.

type Gender = 'm' | 'f' | null;

const SMALL = (
  'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve ' +
  'veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve'
).split(' ');
const TENS = ' · · treinta cuarenta cincuenta sesenta setenta ochenta noventa'.split(' ');
const HUNDREDS = '· ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos'.split(' ');
const MONTHS = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const ORDINALS = (
  'primero segundo tercero cuarto quinto sexto séptimo octavo noveno décimo undécimo duodécimo decimotercero decimocuarto decimoquinto ' +
  'decimosexto decimoséptimo decimoctavo decimonoveno vigésimo'
).split(' ');
const LETTERS: Record<string, string> = {
  A: 'a', B: 'be', C: 'ce', D: 'de', E: 'e', F: 'efe', G: 'ge', H: 'hache', I: 'i', J: 'jota', K: 'ka', L: 'ele', M: 'eme', N: 'ene',
  Ñ: 'eñe', O: 'o', P: 'pe', Q: 'cu', R: 'erre', S: 'ese', T: 'te', U: 'u', V: 'uve', W: 'uve doble', X: 'equis', Y: 'i griega', Z: 'zeta',
}; // prettier-ignore

/** Acronyms with vowels that are still spelled out. Those without any always are. */
const SPELLED = new Set(['DNI', 'IA', 'CPU', 'GPU', 'USB', 'URL', 'UE', 'ONG', 'AEAT', 'API', 'IP', 'IRPF', 'ITV', 'UCI', 'ADN']);

const ABBREVIATIONS: [RegExp, string][] = [
  [/\bDra\.\s?/g, 'doctora '],
  [/\bDr\.\s?/g, 'doctor '],
  [/\bSra\.\s?/g, 'señora '],
  [/\bSr\.\s?/g, 'señor '],
  [/\bSrta\.\s?/g, 'señorita '],
  [/\b[Uu]d\.\s?/g, 'usted '],
  [/\bEE\.\s?UU\.?/g, 'Estados Unidos'],
  [/\b[Pp]\.\s?ej\./g, 'por ejemplo'],
  [/\b[Aa]prox\./g, 'aproximadamente'],
  [/\b[Tt]el\.\s?/g, 'teléfono '],
  [/\b[Aa]vda\.\s?/g, 'avenida '],
  [/\betc\./g, 'etcétera.'],
  [/\b[Nn]\.?º\s?/g, 'número '],
  [/\ba\.\s?m\./g, 'de la mañana'],
  [/\bp\.\s?m\./g, 'de la tarde'],
];

/** Unit: singular, plural, gender. */
const UNITS: Record<string, [string, string, Gender]> = {
  'km/h': ['kilómetro por hora', 'kilómetros por hora', 'm'],
  'm/s': ['metro por segundo', 'metros por segundo', 'm'],
  km: ['kilómetro', 'kilómetros', 'm'],
  cm: ['centímetro', 'centímetros', 'm'],
  mm: ['milímetro', 'milímetros', 'm'],
  'm²': ['metro cuadrado', 'metros cuadrados', 'm'],
  m2: ['metro cuadrado', 'metros cuadrados', 'm'],
  'm³': ['metro cúbico', 'metros cúbicos', 'm'],
  m: ['metro', 'metros', 'm'],
  kg: ['kilo', 'kilos', 'm'],
  mg: ['miligramo', 'miligramos', 'm'],
  g: ['gramo', 'gramos', 'm'],
  ml: ['mililitro', 'mililitros', 'm'],
  l: ['litro', 'litros', 'm'],
  kWh: ['kilovatio hora', 'kilovatios hora', 'm'],
  kW: ['kilovatio', 'kilovatios', 'm'],
  W: ['vatio', 'vatios', 'm'],
  TB: ['tera', 'teras', 'm'],
  GB: ['giga', 'gigas', 'm'],
  MB: ['mega', 'megas', 'm'],
  KB: ['ka', 'kas', 'm'],
  GHz: ['gigahercio', 'gigahercios', 'm'],
  MHz: ['megahercio', 'megahercios', 'm'],
  Hz: ['hercio', 'hercios', 'm'],
  min: ['minuto', 'minutos', 'm'],
  h: ['hora', 'horas', 'f'],
  s: ['segundo', 'segundos', 'm'],
  '°C': ['grado', 'grados', 'm'],
  'ºC': ['grado', 'grados', 'm'],
  '°': ['grado', 'grados', 'm'],
};

const CURRENCIES: Record<string, [string, string, Gender, string]> = {
  '€': ['euro', 'euros', 'm', 'céntimos'],
  EUR: ['euro', 'euros', 'm', 'céntimos'],
  $: ['dólar', 'dólares', 'm', 'centavos'],
  USD: ['dólar', 'dólares', 'm', 'centavos'],
  '£': ['libra', 'libras', 'f', 'peniques'],
};

/** Words that follow a number without being what it counts. */
const NOT_COUNTED = new Set('de del y o u a al en que con por para es son más menos ni pero como hasta desde cada entre sobre según si no se ya la el las los un una'.split(' '));
const MASCULINE = new Set('día días problema problemas mapa mapas programa programas idioma idiomas tema temas sistema sistemas planeta planetas clima climas poema poemas'.split(' '));
const FEMININE = new Set('veces vez partes parte noches noche tardes tarde clases clase llaves llave fotos foto manos mano redes red leyes ley luces luz voces voz frases frase calles calle bases base fases fase series serie imágenes imagen'.split(' '));

/** An integer in words. `gender` is that of what it counts, or null for a number on its own. */
export function numberWords(n: number, gender: Gender = null): string {
  if (n < 0) return `menos ${numberWords(-n, gender)}`;
  if (n >= 1e12) return [...String(n)].map((d) => SMALL[+d]).join(' ');
  const one = (words: string) => {
    if (gender === 'f') return words.replace(/uno$/, 'una');
    return gender === 'm' ? words.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un') : words;
  };
  if (n < 30) return one(SMALL[n]);
  if (n < 100) return n % 10 ? `${TENS[Math.floor(n / 10)]} y ${one(SMALL[n % 10])}` : TENS[n / 10];
  if (n === 100) return 'cien';
  const rest = (part: number) => (part ? ` ${numberWords(part, gender)}` : '');
  if (n < 1000) {
    const hundreds = HUNDREDS[Math.floor(n / 100)];
    return (gender === 'f' ? hundreds.replace(/os$/, 'as') : hundreds) + rest(n % 100);
  }
  if (n < 1e6) {
    const thousands = Math.floor(n / 1000);
    return (thousands === 1 ? 'mil' : `${numberWords(thousands, gender === 'f' ? 'f' : 'm')} mil`) + rest(n % 1000);
  }
  const millions = Math.floor(n / 1e6);
  return (millions === 1 ? 'un millón' : `${numberWords(millions, 'm')} millones`) + rest(n % 1e6);
}

const digits = (text: string) => [...text.replace(/\D/g, '')].map((d) => SMALL[+d]).join(' ');

/** "1.250,5": its whole part and its decimals, as written. */
function parse(text: string): { whole: number; decimals: string } {
  const [whole, decimals = ''] = text.replace(/\.(?=\d{3})/g, '').split(',');
  return { whole: Number(whole), decimals };
}

function decimalWords(text: string, gender: Gender = null): string {
  const { whole, decimals } = parse(text);
  if (!decimals) return numberWords(whole, gender);
  const zeros = decimals.length - decimals.replace(/^0+/, '').length;
  const tail = Number(decimals) ? `${'cero '.repeat(zeros)}${numberWords(Number(decimals))}` : 'cero';
  return `${numberWords(whole)} coma ${tail}`;
}

function money(amount: string, symbol: string, scale = ''): string {
  const [one, many, gender, cents] = CURRENCIES[symbol];
  if (scale) return `${decimalWords(amount, 'm')} ${parse(amount).whole === 1 && !parse(amount).decimals ? 'millón' : 'millones'} de ${many}`;
  const { whole, decimals } = parse(amount);
  const part = Number(decimals.padEnd(2, '0').slice(0, 2));
  if (!whole && part) return `${numberWords(part, 'm')} ${cents}`;
  const of = whole >= 1e6 && whole % 1e6 === 0 ? ' de' : '';
  return `${numberWords(whole, gender)}${of} ${whole === 1 ? one : many}${part ? ` con ${numberWords(part)}` : ''}`;
}

function time(hours: number, minutes: number): string {
  const hour = numberWords(hours, 'f');
  if (!minutes) return hour;
  if (hours <= 12 && minutes === 15) return `${hour} y cuarto`;
  if (hours <= 12 && minutes === 30) return `${hour} y media`;
  return `${hour} ${hours <= 12 ? 'y ' : minutes < 10 ? 'cero ' : ''}${numberWords(minutes)}`;
}

function genderOf(word: string | undefined): Gender {
  if (!word) return null;
  const w = word.toLowerCase();
  if (NOT_COUNTED.has(w)) return null;
  if (MASCULINE.has(w)) return 'm';
  return FEMININE.has(w) || /(as?|i[óo]n(es)?|dad(es)?)$/.test(w) ? 'f' : 'm';
}

const NUMBER = String.raw`\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?`;
const pattern = (source: string, flags = 'g') => new RegExp(source, flags);
const alternatives = (keys: string[]) => [...keys].sort((a, b) => b.length - a.length).map((k) => k.replace(/[$/]/g, '\\$&')).join('|');

const EMAIL = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
const ADDRESS = /\b(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+(?:com|es|org|net|io|dev|ai|app|eu|info|tv|cat))\b(?:\/[^\s,;)]*)?/gi;
const DATE = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b(?!\/)/g;
const TIME = /\b([01]?\d|2[0-4]):([0-5]\d)(?::[0-5]\d)?(?:\s?(?:h|horas)\b)?/g;
const PHONE = /(\+\d{1,3}\s?)?\b([6-9]\d{2})[ ]?(\d{3}[ ]?\d{3}|\d{2}[ ]?\d{2}[ ]?\d{2})\b(?![.,]?\d)/g;
const MONEY_AFTER = pattern(`(?<![\\d.,])(${NUMBER})\\s?(M|millones de\\s)?\\s?(${alternatives(Object.keys(CURRENCIES))})(?![A-Za-z])`);
const MONEY_BEFORE = pattern(`([$£€])\\s?(${NUMBER})`);
const PERCENT = pattern(`(${NUMBER})\\s?%`);
const UNIT = pattern(`(?<![\\d.,/])(${NUMBER})\\s?(${alternatives(Object.keys(UNITS))})(?![\\wáéíóúñ²³/])`);
const ORDINAL = /\b(\d{1,2})(\.)?([ºª])(?=(\s+\p{L})?)/gu;
const VERSION = /\b\d+(?:\.\d+){2,}\b|\b\d+\.(?!\d{3}\b)\d+\b/g;
const THOUSANDS = /^\d{1,3}(\.\d{3})+$/;
const RANGE = /(\d)\s?[-–]\s?(?=\d)/g;
const MINUS = /(^|[\s(¿¡«"])[-−](?=\d)/g;
const PLAIN = pattern(`(?<![\\d.,])(${NUMBER})(?=(?:\\s+(\\p{L}+))?)`, 'gu');

/** The sentence as a voice should read it. */
export function spokenText(text: string): string {
  let s = text.replace(/\p{Extended_Pictographic}\uFE0F?/gu, '');
  s = s.replace(EMAIL, (m) => m.replace(/@/g, ' arroba ').replace(/\./g, ' punto ').replace(/_/g, ' guion bajo ').replace(/-/g, ' guion '));
  s = s.replace(ADDRESS, (_, host: string) => host.replace(/\./g, ' punto ').replace(/-/g, ' guion '));
  for (const [from, to] of ABBREVIATIONS) s = s.replace(from, to);
  s = s.replace(DATE, (m, d: string, mo: string, y?: string) => {
    const day = Number(d);
    const month = Number(mo);
    if (day < 1 || day > 31 || month < 1 || month > 12 || (!y && d.length + mo.length < 4)) return m;
    const year = y ? ` de ${numberWords(y.length === 2 ? 2000 + Number(y) : Number(y))}` : '';
    return `${day === 1 ? 'uno' : numberWords(day)} de ${MONTHS[month - 1]}${year}`;
  });
  s = s.replace(/(\d:\d\d)\s?[-–]\s?(?=\d{1,2}:)/g, '$1 a ');
  s = s.replace(TIME, (_, h: string, m: string) => time(Number(h), Number(m)));
  s = s.replace(PHONE, (_, prefix: string | undefined, a: string, b: string) => {
    const groups = [a, ...(b.includes(' ') ? b.split(' ') : b.match(/\d{3}/g)!)].map(digits);
    return `${prefix ? `más ${numberWords(Number(prefix.replace(/\D/g, '')))}, ` : ''}${groups.join(', ')}`;
  });
  s = s.replace(MINUS, '$1menos ');
  s = s.replace(MONEY_AFTER, (_, n: string, scale: string | undefined, symbol: string) => money(n, symbol, scale));
  s = s.replace(MONEY_BEFORE, (_, symbol: string, n: string) => money(n, symbol));
  s = s.replace(PERCENT, (_, n: string) => `${decimalWords(n)} por ciento`);
  s = s.replace(ORDINAL, (m, n: string, dot: string | undefined, mark: string, noun: string | undefined) => {
    const value = Number(n);
    // "33º" alone is a temperature; "2.º" or "2º piso" is a place in a row.
    if (mark === 'º' && !dot && !noun) return `${numberWords(value, 'm')} ${value === 1 ? 'grado' : 'grados'}`;
    const word = ORDINALS[value - 1];
    if (!word) return numberWords(value);
    if (mark === 'ª') return word.replace(/o$/, 'a');
    return noun ? word.replace(/(primer|tercer)o$/, '$1') : word;
  });
  s = s.replace(UNIT, (_, n: string, unit: string) => {
    const [one, many, gender] = UNITS[unit];
    return `${decimalWords(n, gender)} ${n === '1' ? one : many}`;
  });
  s = s.replace(VERSION, (m) => (THOUSANDS.test(m) ? m : m.split('.').map((part) => (part.length > 1 && part[0] === '0' ? digits(part) : numberWords(Number(part)))).join(' punto ')));
  s = s.replace(RANGE, '$1 a ');
  // "M5", "5G": the letter and the number are read apart.
  s = s.replace(/(\p{L})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2');
  s = s.replace(PLAIN, (_, n: string, next?: string) => (/^0\d/.test(n) ? digits(n) : decimalWords(n, genderOf(next))));
  s = s.replace(/\b[A-ZÑ]{2,5}\b/g, (m) => (SPELLED.has(m) || !/[AEIOU]/.test(m) ? [...m].map((c) => LETTERS[c]).join(' ') : m));
  s = s.replace(/\s&\s/g, ' y ').replace(/\s\+\s/g, ' más ').replace(/\s=\s/g, ' igual a ').replace(/\by\/o\b/g, 'y o');
  return s.replace(/[*_#`~|<>]/g, '').replace(/\s+/g, ' ').trim();
}
