import { classificationLabel } from './classification-label';
import { classifyResult } from './classification';
import { EquationSex } from '../entities/anthropometry.enums';

describe('Risk classification wording', () => {
  it.each([
    ['waistHeightRatio', 'lower-risk', 'Menor risco', 'Baixo risco'],
    ['waistHeightRatio', 'attention', 'Atenção', 'Risco aumentado'],
    ['waistHipRatio', 'low', 'Baixo', 'Baixo risco'],
    ['waistHipRatio', 'moderate', 'Moderado', 'Risco moderado'],
    ['waistHipRatio', 'high', 'Alto', 'Alto risco'],
    ['waistHipRatio', 'very-high', 'Muito alto', 'Risco muito elevado'],
  ])(
    'formats %s/%s without mutating stored classifications',
    (metric, code, label, expected) => {
      const source = Object.freeze({
        code,
        label,
        criteriaVersion: 'original',
        description: 'original description',
      });
      expect(classificationLabel(metric, source)).toBe(expected);
      expect(source).toEqual({
        code,
        label,
        criteriaVersion: 'original',
        description: 'original description',
      });
    },
  );
  it('preserves the existing RCE threshold and RCQ age/sex criteria', () => {
    const low = classifyResult('waistHeightRatio', 0.499);
    const attention = classifyResult('waistHeightRatio', 0.5);
    const moderate = classifyResult(
      'waistHipRatio',
      0.89,
      EquationSex.MALE,
      44,
    );
    expect(low.code).toBe('lower-risk');
    expect(attention.code).toBe('attention');
    expect(moderate.code).toBe('moderate');
    expect(classificationLabel('waistHeightRatio', attention)).toBe(
      'Risco aumentado',
    );
    expect(classificationLabel('waistHipRatio', moderate)).toBe(
      'Risco moderado',
    );
  });
  it('leaves BMI, unknown classifications and absent labels unchanged', () => {
    expect(
      classificationLabel('bmi', { code: 'normal', label: 'Peso normal' }),
    ).toBe('Peso normal');
    expect(
      classificationLabel('waistHipRatio', {
        code: 'historical',
        label: 'Texto histórico',
      }),
    ).toBe('Texto histórico');
    expect(classificationLabel('waistHeightRatio', null)).toBeNull();
  });
});
