const TRAIT_NAMES = Object.freeze({
  R: 'Realistic',
  I: 'Investigative',
  A: 'Artistic',
  S: 'Social',
  E: 'Enterprising',
  C: 'Conventional',
});

function splitHollandLetters(value) {
  const raw = String(value || '').toUpperCase();
  return raw.match(/[RIASEC]/g) || [];
}

function formatHollandCode(code) {
  const letters = splitHollandLetters(code).join('');
  if (!letters) return String(code || '');
  const names = letters.split('').map((letter) => TRAIT_NAMES[letter]).filter(Boolean);
  return names.length ? `${letters} — ${names.join(' · ')}` : letters;
}

function formatHollandAlignment(alignment) {
  const letters = splitHollandLetters(alignment);
  if (!letters.length) return String(alignment || '');
  return letters.map((letter) => TRAIT_NAMES[letter]).filter(Boolean).join(' · ');
}

module.exports = {
  TRAIT_NAMES,
  splitHollandLetters,
  formatHollandCode,
  formatHollandAlignment,
};
