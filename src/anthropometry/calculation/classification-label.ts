// Wording only: use the registered classification, without recalculating thresholds.
export function classificationLabel(
  metric: string,
  classification: Record<string, unknown> | null,
): string | null {
  if (!classification) return null;
  const code =
    typeof classification.code === 'string' ? classification.code : '';
  if (metric === 'waistHeightRatio') {
    const labels: Record<string, string> = {
      'lower-risk': 'Baixo risco',
      attention: 'Risco aumentado',
    };
    if (labels[code]) return labels[code];
  }
  if (metric === 'waistHipRatio') {
    const labels: Record<string, string> = {
      low: 'Baixo risco',
      moderate: 'Risco moderado',
      high: 'Alto risco',
      'very-high': 'Risco muito elevado',
    };
    if (labels[code]) return labels[code];
  }
  return typeof classification.label === 'string' ? classification.label : null;
}
