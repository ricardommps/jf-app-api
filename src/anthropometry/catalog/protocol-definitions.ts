import {
  AnthropometryProtocol,
  EquationSex,
} from '../entities/anthropometry.enums';
import {
  ProtocolDefinition,
  ProtocolReference,
  ProtocolVariantDefinition,
} from './protocol-catalog.types';

export const ANTHROPOMETRY_PROTOCOL_DEFINITIONS = Symbol(
  'ANTHROPOMETRY_PROTOCOL_DEFINITIONS',
);

const jpMen: ProtocolReference = {
  title: 'Jackson e Pollock (1978)',
  citation:
    'Generalized equations for predicting body density of men. British Journal of Nutrition. 40(3):497–504. DOI:10.1079/BJN19780152.',
  url: 'https://doi.org/10.1079/BJN19780152',
};
const jpWomen: ProtocolReference = {
  title: 'Jackson, Pollock e Ward (1980)',
  citation:
    'Generalized equations for predicting body density of women. Med Sci Sports Exerc. 12(3):175–181. PMID:7402053.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/7402053/',
};
const guedes: ProtocolReference = {
  title: 'Guedes (1985)',
  citation:
    'Estudo da gordura corporal através da mensuração dos valores de densidade corporal e da espessura de dobras cutâneas em universitários. Kinesis. DOI:10.5902/231654648617. Tabela original de desenvolvimento ainda pendente de conferência.',
  url: 'https://periodicos.ufsm.br/kinesis/article/view/8617',
};
const petroski: ProtocolReference = {
  title: 'Petroski (1995)',
  citation:
    'Desenvolvimento e validação de equações generalizadas para a estimativa da densidade corporal em adultos. Tese, UFSM. Registro bibliográfico; fac-símile das equações pendente de conferência.',
  url: 'https://cev.org.br/biblioteca/desenvolvimento-validacao-equacoes-generalizadas-para-estimativa-densidade-corporal-adultos/',
};

function pending(
  equationSex: EquationSex,
  reference: ProtocolReference,
  validationMessage: string,
): ProtocolVariantDefinition {
  return {
    equationSex,
    references: [reference],
    validationStatus: 'pending',
    validationMessage,
    rules: null,
    approval: null,
  };
}

// Runtime catalog, not the research candidates in docs/. Approval requires a NEW version.
// No coefficients, candidate skinfold sets or unapproved age limits are loaded here.
export const PENDING_PROTOCOL_DEFINITIONS: readonly ProtocolDefinition[] = [
  {
    code: AnthropometryProtocol.JACKSON_POLLOCK_3,
    version: 'pending-v1',
    name: 'Jackson & Pollock — 3 dobras',
    skinfoldCount: 3,
    active: true,
    variants: [
      pending(
        EquationSex.MALE,
        jpMen,
        'Aguardando definição da técnica de coleta e aprovação profissional.',
      ),
      pending(
        EquationSex.FEMALE,
        jpWomen,
        'Aguardando conferência do original, técnica de coleta e aprovação profissional.',
      ),
    ],
  },
  {
    code: AnthropometryProtocol.JACKSON_POLLOCK_7,
    version: 'pending-v1',
    name: 'Jackson & Pollock — 7 dobras',
    skinfoldCount: 7,
    active: true,
    variants: [
      pending(
        EquationSex.MALE,
        jpMen,
        'Aguardando definição da técnica de coleta e aprovação profissional.',
      ),
      pending(
        EquationSex.FEMALE,
        jpWomen,
        'Há divergência de coeficiente nas reproduções. Aguardando conferência do original e aprovação profissional.',
      ),
    ],
  },
  {
    code: AnthropometryProtocol.GUEDES_1985,
    version: 'pending-v1',
    name: 'Guedes (1985)',
    skinfoldCount: 3,
    active: true,
    variants: [
      pending(
        EquationSex.MALE,
        guedes,
        'Aguardando a tabela original de desenvolvimento, técnica de coleta e aprovação profissional.',
      ),
      pending(
        EquationSex.FEMALE,
        guedes,
        'Há divergência na faixa etária das referências. Aguardando conferência do original e aprovação profissional.',
      ),
    ],
  },
  {
    code: AnthropometryProtocol.PETROSKI_1995,
    version: 'pending-v1',
    name: 'Petroski (1995)',
    skinfoldCount: 4,
    active: true,
    variants: [
      pending(
        EquationSex.MALE,
        petroski,
        'Aguardando conferência da variante e faixa etária na tese e aprovação profissional.',
      ),
      pending(
        EquationSex.FEMALE,
        petroski,
        'A variante feminina (F9 ou F11) ainda precisa ser definida e aprovada pelo profissional.',
      ),
    ],
  },
];

// Decisions supplied by Joana Foltz through the user on 2026-12-02.
// Preserve pending-v1 as historical data; never silently upgrade saved selections.
export const CLINICAL_PROTOCOL_VERSION = 'foltz-2026-12-02-v1';
const technique =
  'Coleta no lado direito com adipômetro. Duas leituras iguais: usar o valor; se divergirem, terceira leitura e mediana das três. Utilizar o valor consolidado.';
const siri: ProtocolReference = {
  title: 'Siri (1961)',
  citation:
    'Body composition from fluid spaces and density: analysis of methods. Equação 10, p.230. Reprodução 1993, PMID:8286893.',
  url: 'https://pubmed.ncbi.nlm.nih.gov/8286893/',
};
const specifications = [
  {
    code: 'jackson-pollock-3',
    sexes: [
      {
        folds: ['chest', 'abdominal', 'thigh'],
        min: 18,
        max: 61,
        age: true,
        method: 'jp1978-m-eq5-v1',
      },
      {
        folds: ['triceps', 'suprailiac', 'thigh'],
        min: 18,
        max: 55,
        age: true,
        method: 'jpw1980-f-3-v1',
      },
    ],
  },
  {
    code: 'jackson-pollock-7',
    sexes: [
      {
        folds: [
          'chest',
          'midaxillary',
          'triceps',
          'subscapular',
          'abdominal',
          'suprailiac',
          'thigh',
        ],
        min: 18,
        max: 61,
        age: true,
        method: 'jp1978-m-eq1-v1',
      },
      {
        folds: [
          'chest',
          'midaxillary',
          'triceps',
          'subscapular',
          'abdominal',
          'suprailiac',
          'thigh',
        ],
        min: 18,
        max: 55,
        age: true,
        method: 'jpw1980-f-7-v1',
      },
    ],
  },
  {
    code: 'guedes-1985',
    sexes: [
      {
        folds: ['triceps', 'suprailiac', 'abdominal'],
        min: 17,
        max: 27,
        age: false,
        method: 'guedes1985-m-3-v1',
      },
      {
        folds: ['subscapular', 'suprailiac', 'thigh'],
        min: 18,
        max: 29,
        age: false,
        method: 'guedes1985-f-3-v1',
      },
    ],
  },
  {
    code: 'petroski-1995',
    sexes: [
      {
        folds: ['subscapular', 'triceps', 'suprailiac', 'calf'],
        min: 18,
        max: 66,
        age: true,
        method: 'petroski1995-m7-v1',
      },
      {
        folds: ['subscapular', 'triceps', 'suprailiac', 'calf'],
        min: 18,
        max: 51,
        age: true,
        method: 'petroski1995-f9-v1',
      },
    ],
  },
];
export const APPROVED_PROTOCOL_DEFINITIONS: readonly ProtocolDefinition[] =
  PENDING_PROTOCOL_DEFINITIONS.map((definition) => {
    const spec = specifications.find((s) => s.code === definition.code);
    return {
      ...definition,
      version: CLINICAL_PROTOCOL_VERSION,
      active: true,
      variants: definition.variants.map((variant, index) => {
        const rule = spec.sexes[index];
        return {
          equationSex: variant.equationSex,
          validationStatus: 'approved' as const,
          validationMessage: null,
          approval: {
            approvedBy:
              'Joana Foltz — decisões comunicadas pelo responsável pelo projeto',
            approvedAt: '2026-12-02T00:00:00-03:00',
            evidenceVersion: 'foltz-decisions-2026-12-02-v1',
          },
          references: [
            ...variant.references,
            ...(definition.code === AnthropometryProtocol.GUEDES_1985
              ? [
                  {
                    title:
                      'Guedes e Guedes (1990) — equações republicadas pelos autores',
                    citation:
                      'O estudo da composição corporal. Revista da Fundação de Esporte e Turismo, 2(2):15–20, p.17. Fórmulas masculina e feminina e exemplo de 32,4 mm. Dissertação original de 1985 não obtida; não confundir o artigo descritivo Kinesis com a tabela de desenvolvimento.',
                    url: 'https://livrozilla.com/doc/556193/o-estudo-da-composi%C3%A7%C3%A3o-corporal---boletim-brasileiro-de-e...',
                  },
                ]
              : []),
            ...(definition.code === AnthropometryProtocol.PETROSKI_1995
              ? [
                  {
                    title: 'Petroski (1995), tese — Tabelas 4 e 9',
                    citation:
                      'Desenvolvimento e validação de equações generalizadas para a estimativa da densidade corporal em adultos. UFSM. F9: Tabela 4, p.68; M7: Tabela 9, p.81. Texto do original consultado em cópia de terceiro, procedência explicitada.',
                    url: 'https://pt.scribd.com/document/8955761/Tese-Edio-Petroski',
                  },
                ]
              : []),
            ...(definition.code.startsWith('jackson') &&
            variant.equationSex === EquationSex.FEMALE
              ? [
                  {
                    title:
                      'Jackson, Pollock e Ward (1980) — cópia do artigo original',
                    citation:
                      'Generalized equations for predicting body density of women. Tabela 4, p.178. Cópia pública do original, OCR imperfeito; conferência cruzada com anexo IX/X da tese de Petroski. Coeficiente JP7 0,00046971 confirmado pela assessoria.',
                    url: 'https://www.scribd.com/document/652192263/jackson1980-pdf',
                  },
                ]
              : []),
            siri,
          ],
          rules: {
            requiredSkinfolds:
              rule.folds as import('./protocol-catalog.types').SkinfoldKey[],
            requiresAge: rule.age,
            minAgeYears: rule.min,
            maxAgeYears: rule.max,
            requiredInputs:
              rule.method === 'petroski1995-f9-v1'
                ? (['ageYears', 'weightKg', 'heightCm'] as const)
                : (['ageYears'] as const),
            criteria:
              technique +
              ' Idade em anos completos na data da avaliação, limites inclusivos.' +
              (definition.code === AnthropometryProtocol.PETROSKI_1995 &&
              variant.equationSex === EquationSex.FEMALE
                ? ' Variante feminina F9.'
                : '') +
              (definition.code === AnthropometryProtocol.GUEDES_1985 &&
              variant.equationSex === EquationSex.FEMALE
                ? ' Faixa de 18–29 anos adotada pela assessoria.'
                : ''),
            methodVersion: rule.method,
            densityConversionVersion: 'siri1961-eq10-v1',
          },
        };
      }),
    };
  });
export const PROTOCOL_DEFINITIONS: readonly ProtocolDefinition[] = [
  ...PENDING_PROTOCOL_DEFINITIONS.map((definition) => ({
    ...definition,
    active: false,
  })),
  ...APPROVED_PROTOCOL_DEFINITIONS,
];
