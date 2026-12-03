export function assessmentPdfFilename(
  customerName: string,
  assessmentDate: string,
  version: number,
): string {
  const name =
    customerName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 120)
      .replace(/^-+|-+$/g, '') || 'aluno';
  return `avaliacao-antropometrica-${name}-data-${assessmentDate}-v${version}.pdf`;
}
