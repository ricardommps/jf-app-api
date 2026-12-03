"""Verificação matemática do dossiê BACK-02; não é motor da API nem aprovação clínica.

Execute com Python 3.11+ (stdlib) a partir de qualquer diretório.
Não importa src, não grava banco e não habilita protocolos.
"""
from decimal import Decimal, localcontext
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def calculate(candidate, inputs):
    """Decimal com 50 dígitos significativos; nenhuma quantização intermediária."""
    with localcontext() as ctx:
        ctx.prec = 50
        measures = inputs['skinfolds']
        total = sum((Decimal(str(measures[k])) for k in candidate['requiredSkinfoldsCandidate']), Decimal(0))
        assert total > 0
        variables = {
            'constant': Decimal(1), 'sum': total, 'sumSquared': total * total,
            'log10Sum': total.log10(), 'age': Decimal(str(inputs['ageYears'])),
            'weight': Decimal(str(inputs['weightKg'])), 'height': Decimal(str(inputs['heightCm'])),
        }
        density = sum((Decimal(c) * variables[k] for k, c in candidate['model']['coefficients'].items()), Decimal(0))
        assert density > 0
        fat = Decimal(495) / density - Decimal(450)
        fat_mass = variables['weight'] * fat / Decimal(100)
        return {'skinfoldSumMm': total, 'bodyDensity': density,
                'bodyFatPercentage': fat, 'fatMassKg': fat_mass,
                'fatFreeMassKg': variables['weight'] - fat_mass}


def calculate_float(candidate, inputs):
    """Segunda execução em binary64, representativa da aritmética Number futura."""
    total = sum(float(inputs['skinfolds'][k]) for k in candidate['requiredSkinfoldsCandidate'])
    variables = {'constant': 1., 'sum': total, 'sumSquared': total**2,
                 'log10Sum': math.log10(total), 'age': float(inputs['ageYears']),
                 'weight': float(inputs['weightKg']), 'height': float(inputs['heightCm'])}
    density = sum(float(c) * variables[k] for k, c in candidate['model']['coefficients'].items())
    fat = 495 / density - 450
    fat_mass = variables['weight'] * fat / 100
    return {'skinfoldSumMm': total, 'bodyDensity': density, 'bodyFatPercentage': fat,
            'fatMassKg': fat_mass, 'fatFreeMassKg': variables['weight'] - fat_mass}


def main():
    evidence = json.loads((ROOT / 'protocol-evidence.json').read_text())
    vectors = json.loads((ROOT / 'reference-cases.json').read_text())
    candidates = {c['candidateId']: c for c in evidence['candidates']}
    reference_ids = {r['id'] for r in evidence['references']}
    assert len(candidates) == 9
    assert evidence['researchOnly'] and vectors['researchOnly']
    combinations = set()
    for candidate in candidates.values():
        assert candidate['validationStatus'] == 'pending'
        assert candidate['professionalApproval'] is None and not candidate['usable']
        assert set(candidate['sourceIds']) <= reference_ids
        if not candidate['alternative']:
            combinations.add((candidate['protocolCode'], candidate['equationSex']))
    assert len(combinations) == 8
    assert {c['candidateId'] for c in vectors['cases']} == set(candidates)
    for case in vectors['cases']:
        candidate = candidates[case['candidateId']]
        values = calculate(candidate, case['input'])
        floats = calculate_float(candidate, case['input'])
        for metric, expected in case['expectedUnrounded'].items():
            assert abs(values[metric] - Decimal(expected)) <= Decimal('1e-35'), (case['candidateId'], metric)
            tolerance = float(vectors['binary64AbsoluteTolerances'][metric])
            assert abs(floats[metric] - float(expected)) <= tolerance, (case['candidateId'], metric, 'binary64')
        assert abs(values['fatMassKg'] + values['fatFreeMassKg'] - Decimal(str(case['input']['weightKg']))) <= Decimal('1e-35')
        # Dobras adicionais não devem entrar na soma da variante.
        unused = set(case['input']['skinfolds']) - set(candidate['requiredSkinfoldsCandidate'])
        if unused:
            altered = {**case['input'], 'skinfolds': {**case['input']['skinfolds'], **{k: 99 for k in unused}}}
            assert calculate(candidate, altered) == values
        # Guedes não possui termo idade; limite de aplicação ainda é obrigatório no catálogo.
        if not candidate['requiresAgeInEquation']:
            assert calculate(candidate, {**case['input'], 'ageYears': 25}) == values
        print(case['candidateId'], 'D='+format(values['bodyDensity'], '.8f'), '%G='+format(values['bodyFatPercentage'], '.8f'))
    print('OK: 8 combinações + 1 alternativa; 9 casos Decimal/binary64, referências e bloqueio de aprovação conferidos.')
    print('Resultado verifica aritmética das candidatas; não valida cientificamente as equações.')


if __name__ == '__main__':
    main()
