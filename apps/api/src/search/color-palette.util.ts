export function classifyHexToPaletteFamily(hex: string): string {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return 'neutral';
  }

  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;

  if (lightness < 0.18) return 'charcoal';
  if (lightness > 0.86) return 'ivory';

  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  if (saturation < 0.14) return 'neutral';

  let hue = 0;
  if (delta !== 0) {
    if (max === r) {
      hue = ((g - b) / delta) % 6;
    } else if (max === g) {
      hue = (b - r) / delta + 2;
    } else {
      hue = (r - g) / delta + 4;
    }
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  if (hue < 20 || hue >= 335) return 'crimson';
  if (hue < 50) return 'ochre';
  if (hue < 75) return 'gold';
  if (hue < 165) return 'emerald';
  if (hue < 195) return 'teal';
  if (hue < 255) return 'cobalt';
  return 'violet';
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cb = b[j - 1];
      const cost = ca === cb ? 0 : 1;
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    for (let j = 0; j <= n; j++) {
      prev[j] = curr[j] ?? 0;
    }
  }

  return prev[n] ?? 0;
}

export function matchesTypoTolerantQuery(queryText: string, haystackFields: string[]): boolean {
  const tokens = queryText
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);

  if (tokens.length === 0) return true;

  const haystackWords = haystackFields
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  const combinedText = haystackFields.join(' ').toLowerCase();

  return tokens.every((token) => {
    if (combinedText.includes(token)) return true;

    const maxTypos = token.length >= 8 ? 2 : token.length >= 4 ? 1 : 0;
    if (maxTypos === 0) return false;

    return haystackWords.some((word) => {
      if (Math.abs(word.length - token.length) > maxTypos) return false;
      return levenshteinDistance(token, word) <= maxTypos;
    });
  });
}
