import { assessmentPdfFilename } from './pdf-filename';

describe('Assessment PDF download filename', () => {
  it('includes student, assessment date and assessment version', () => {
    expect(assessmentPdfFilename('Ricardo Matta', '2026-12-02', 1)).toBe(
      'avaliacao-antropometrica-ricardo-matta-data-2026-12-02-v1.pdf',
    );
  });
  it('removes accents and characters unsafe in an attachment header', () => {
    expect(
      assessmentPdfFilename('  Josué / D’Ávila\r\n" ', '2026-12-02', 2),
    ).toBe('avaliacao-antropometrica-josue-d-avila-data-2026-12-02-v2.pdf');
  });
  it('handles an empty slug and limits the length of names', () => {
    expect(assessmentPdfFilename('你好', '2026-12-02', 3)).toBe(
      'avaliacao-antropometrica-aluno-data-2026-12-02-v3.pdf',
    );
    expect(
      assessmentPdfFilename('a'.repeat(200), '2026-12-02', 1).length,
    ).toBeLessThan(200);
  });
});
