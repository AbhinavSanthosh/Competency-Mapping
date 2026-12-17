const TRAIT_NAMES: Record<string, string> = {
  R: 'Realistic',
  I: 'Investigative',
  A: 'Artistic',
  S: 'Social',
  E: 'Enterprising',
  C: 'Conventional',
};

function splitHollandLetters(value?: string | null): string[] {
  const raw = String(value || '').toUpperCase();
  return raw.match(/[RIASEC]/g) || [];
}

export function formatHollandCode(code?: string | null): string {
  const letters = splitHollandLetters(code).join('');
  if (!letters) return String(code || '');
  const names = letters
    .split('')
    .map((letter) => TRAIT_NAMES[letter])
    .filter(Boolean);
  return names.length ? `${letters} — ${names.join(' · ')}` : letters;
}

export function formatHollandNames(code?: string | null): string {
  const letters = Array.from(new Set(splitHollandLetters(code)));
  return letters
    .map((letter) => TRAIT_NAMES[letter])
    .filter(Boolean)
    .join(' · ');
}

export function formatHollandAlignment(alignment?: string | null): string {
  const letters = splitHollandLetters(alignment);
  if (!letters.length) return String(alignment || '');
  return letters
    .map((letter) => TRAIT_NAMES[letter])
    .filter(Boolean)
    .join(' · ');
}
