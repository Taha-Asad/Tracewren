export function computeReportDisplayId(progNameOrSlug?: string, orgNameOrSlug?: string, seq = 1): string {
  const base = (progNameOrSlug || orgNameOrSlug || 'BBT').trim();
  const parts = base.split(/[\s\-_]+/).filter(Boolean);
  let prefix = '';
  if (parts.length > 1) {
    prefix = parts.map((p) => p[0].toUpperCase()).join('').slice(0, 4);
  } else if (base.length <= 4) {
    prefix = base.toUpperCase();
  } else {
    prefix = base.slice(0, 4).toUpperCase();
  }
  if (base.toLowerCase() === 'taha') prefix = 'TH';
  const num = String(seq).padStart(2, '0');
  return `${prefix}-${num}`;
}
