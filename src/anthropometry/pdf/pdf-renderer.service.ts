import { classificationLabel } from '../calculation/classification-label';
import { Injectable } from '@nestjs/common';
import PDFDocument = require('pdfkit');
import { join } from 'path';
import { Readable } from 'stream';
import { PdfSource } from './pdf-source';
import { PROTOCOL_DEFINITIONS } from '../catalog/protocol-definitions';
import {
  PERIMETRY_KEYS,
  SKINFOLD_KEYS,
  ResultKey,
} from '../entities/anthropometry.enums';
import { roundCalculationValue } from '../calculation/calculation-presentation';

export const PDF_TEMPLATE_VERSION = 'foltz-anthropometry-6';
export const PDF_MAX_BYTES = 2097152;
export const PDF_MAX_PAGES = 20;
const labels: Record<string, string> = {
  shoulders: 'Ombros',
  chest: 'Tórax / peitoral',
  abdomen: 'Abdômen',
  waist: 'Cintura',
  hip: 'Quadril',
  neck: 'Pescoço',
  wrist: 'Punho',
  rightArmRelaxed: 'Braço direito relaxado',
  leftArmRelaxed: 'Braço esquerdo relaxado',
  rightArmContracted: 'Braço direito contraído',
  leftArmContracted: 'Braço esquerdo contraído',
  rightThigh: 'Coxa direita',
  leftThigh: 'Coxa esquerda',
  rightCalf: 'Panturrilha direita',
  leftCalf: 'Panturrilha esquerda',
  subscapular: 'Subescapular',
  triceps: 'Tríceps',
  biceps: 'Bíceps',
  midaxillary: 'Axilar média',
  abdominal: 'Abdominal',
  suprailiac: 'Suprailíaca',
  thigh: 'Coxa',
  calf: 'Panturrilha',
  bmi: 'Índice de massa corporal',
  waistHipRatio: 'RCQ — Relação cintura / quadril',
  waistHeightRatio: 'RCE — Relação cintura / estatura',
  skinfoldSumMm: 'Soma das dobras do protocolo',
  bodyDensity: 'Densidade corporal',
  bodyFatPercentage: 'Gordura corporal',
  fatMassKg: 'Massa de gordura',
  fatFreeMassKg: 'Massa livre de gordura',
};
const number = (value: string | number) =>
  Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 5 });
const date = (value: string) =>
  value ? value.slice(0, 10).split('-').reverse().join('/') : 'Não informado';

@Injectable()
export class AnthropometryPdfRenderer {
  async render(source: PdfSource, templateVersion: string): Promise<Buffer> {
    if (
      ![
        PDF_TEMPLATE_VERSION,
        'foltz-anthropometry-5',
        'foltz-anthropometry-4',
        'foltz-anthropometry-3',
        'foltz-anthropometry-2',
        'foltz-anthropometry-1',
      ].includes(templateVersion)
    )
      throw new Error('TEMPLATE_UNAVAILABLE');
    return new Promise((resolve, reject) => {
      const currentTemplate = [
        PDF_TEMPLATE_VERSION,
        'foltz-anthropometry-5',
      ].includes(templateVersion);
      const brandedHeader = [
        PDF_TEMPLATE_VERSION,
        'foltz-anthropometry-5',
        'foltz-anthropometry-4',
        'foltz-anthropometry-3',
      ].includes(templateVersion);
      const stamp = new Date(source.finalizedAt);
      const doc = new PDFDocument({
        size: 'A4',
        font: join(__dirname, 'assets', 'NotoSans-Regular.ttf'),
        margins: {
          top: brandedHeader ? 200 : 76,
          bottom: 65,
          left: 46,
          right: 46,
        },
        bufferPages: true,
        info: {
          Title: 'Avaliação antropométrica',
          Author: 'Foltz Assessoria Esportiva',
          Creator: templateVersion,
          CreationDate: stamp,
          ModDate: stamp,
        },
      });
      const chunks: Buffer[] = [];
      let size = 0;
      let pages = 1;
      const started = Date.now();
      const fail = (error: Error) => {
        (doc as unknown as Readable).destroy(error);
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error('PDF_TIMEOUT')), 8000);
      doc.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      doc.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > PDF_MAX_BYTES) fail(new Error('PDF_SIZE_LIMIT'));
        else chunks.push(chunk);
      });
      doc.on('end', () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
      try {
        doc.registerFont(
          'Regular',
          join(__dirname, 'assets', 'NotoSans-Regular.ttf'),
        );
        doc.registerFont(
          'Bold',
          join(__dirname, 'assets', 'NotoSans-Bold.ttf'),
        );
        doc.on('pageAdded', () => {
          if (brandedHeader) {
            doc.page.margins.top = 94;
            doc.y = 94;
          }
          if (++pages > PDF_MAX_PAGES || Date.now() - started > 8000)
            throw new Error('PDF_LIMIT');
        });
        const room = (height: number) => {
          if (doc.y + height > doc.page.height - 70) doc.addPage();
        };
        const paragraph = (text: string) => {
          doc
            .font('Regular')
            .fontSize(10)
            .fillColor('#242C38')
            .text(text || 'Não informado', 46, doc.y, {
              width: 503,
              lineGap: 4,
              paragraphGap: 5,
            });
          doc.moveDown(0.5);
        };
        const heading = (text: string) => {
          room(65);
          doc
            .moveDown(0.7)
            .font('Bold')
            .fontSize(12)
            .fillColor('#BC243C')
            .text(text);
          doc.moveDown(0.5);
        };
        const row = (label: string, value: string) => {
          doc.font('Regular').fontSize(10);
          const height =
            Math.max(
              doc.heightOfString(label, { width: 295 }),
              doc.heightOfString(value, { width: 190 }),
            ) + 13;
          room(height);
          const y = doc.y;
          doc
            .fillColor('#242C38')
            .text(label, 46, y, { width: 295, lineGap: 2 });
          doc
            .font('Bold')
            .text(value, 350, y, { width: 199, align: 'right', lineGap: 2 });
          doc
            .strokeColor('#E4E7EC')
            .lineWidth(0.5)
            .moveTo(46, y + height - 5)
            .lineTo(549, y + height - 5)
            .stroke();
          doc.x = 46;
          doc.y = y + height;
        };
        heading('Identificação');
        paragraph(
          `Aluno(a): ${source.customerName}\nProfissional: ${source.evaluatorName}`,
        );
        row('Data da avaliação', date(source.assessmentDate));
        row(
          'Nascimento / idade',
          `${date(source.birthDate)} / ${source.ageYears} anos`,
        );
        row(
          'Sexo utilizado na equação',
          source.equationSex === 'male' ? 'Masculino' : 'Feminino',
        );
        row(
          brandedHeader ? 'Massa corporal / altura' : 'Peso / altura',
          `${number(source.weightKg)} kg / ${number(source.heightCm)} cm`,
        );
        heading('Protocolo');
        paragraph(
          currentTemplate || templateVersion === 'foltz-anthropometry-4'
            ? (PROTOCOL_DEFINITIONS.find(
                (protocol) =>
                  protocol.code === source.protocolCode &&
                  protocol.version === source.protocolVersion,
              )?.name ??
                PROTOCOL_DEFINITIONS.find(
                  (protocol) => protocol.code === source.protocolCode,
                )?.name ??
                source.protocolCode)
            : `${source.protocolCode} - versão ${source.protocolVersion}`,
        );
        heading('Resultados');
        for (const r of source.results) {
          const unit =
            { 'kg/m2': 'kg/m²', 'g/cm3': 'g/cm³', ratio: '' }[r.unit] ?? r.unit;
          const isCurrentBmi = currentTemplate && r.key === 'bmi';
          row(
            templateVersion === 'foltz-anthropometry-1' &&
              r.key === 'waistHipRatio'
              ? 'Relação cintura / quadril'
              : templateVersion === 'foltz-anthropometry-1' &&
                  r.key === 'waistHeightRatio'
                ? 'Relação cintura / altura'
                : isCurrentBmi
                  ? `${labels.bmi} (IMC)`
                  : (labels[r.key] ?? r.key),
            `${number(roundCalculationValue(r.key as ResultKey, Number(r.value)))} ${unit}`.trim(),
          );
          if (
            r.classification &&
            !(isCurrentBmi && r.classification.label === 'Peso normal')
          )
            paragraph(
              templateVersion === 'foltz-anthropometry-1'
                ? `Classificação registrada: ${JSON.stringify(r.classification)}`
                : `${(templateVersion === PDF_TEMPLATE_VERSION ? classificationLabel(r.key, r.classification) : r.classification.label) ?? 'Classificação registrada'}${r.classification.description ? ': ' + r.classification.description : ''}`,
            );
        }
        heading('Perimetria');
        for (const key of PERIMETRY_KEYS) {
          const m = source.measurements.find(
            (m) => m.key === `perimetry.${key}`,
          );
          row(labels[key], m ? `${number(m.value)} cm` : 'Não aferido');
        }
        heading('Dobras cutâneas');
        for (const key of SKINFOLD_KEYS) {
          const m = source.measurements.find(
            (m) => m.key === `skinfolds.${key}`,
          );
          row(labels[key], m ? `${number(m.value)} mm` : 'Não aferido');
        }
        heading('Observações');
        paragraph(source.notes);
        heading('Parecer profissional');
        paragraph(source.interpretation);
        heading('Conclusão');
        paragraph(source.conclusion);
        heading('Registro técnico');
        const s = source.scientificSnapshot;
        paragraph(
          `Método: ${s.methodVersion}\nConversão: ${s.densityConversionVersion}\nMotor: ${s.calculationEngineVersion}\nCritérios: ${s.criteriaVersion}\nDobras do protocolo: ${s.appliedRules.requiredSkinfolds.map((k) => labels[k]).join(', ')}\n${s.appliedRules.criteria}`,
        );
        for (const ref of s.references)
          paragraph(
            `${ref.title}\n${ref.citation}${ref.url ? '\n' + ref.url : ''}`,
          );
        const range = doc.bufferedPageRange();
        for (let i = 0; i < range.count; i++) {
          doc.switchToPage(i);
          const bottom = doc.page.margins.bottom;
          doc.page.margins.bottom = 0;
          if (brandedHeader) {
            const firstPage = i === 0;
            doc.image(
              join(__dirname, 'assets', 'foltz-logo.png'),
              firstPage ? (doc.page.width - 240) / 2 : 46,
              firstPage ? 28 : 20,
              { fit: firstPage ? [240, 118] : [100, 49] },
            );
            doc
              .fillColor('#F12440')
              .font('Bold')
              .fontSize(firstPage ? 13 : 11)
              .text(
                'AVALIAÇÃO ANTROPOMÉTRICA',
                firstPage ? 46 : 170,
                firstPage ? 158 : 35,
                {
                  width: firstPage ? 503 : 379,
                  align: firstPage ? 'center' : 'left',
                  lineBreak: false,
                },
              );
            const lineY = firstPage ? 185 : 77;
            doc
              .strokeColor('#DADFE6')
              .moveTo(46, lineY)
              .lineTo(549, lineY)
              .stroke();
          } else {
            doc
              .fillColor('#BC243C')
              .font('Bold')
              .fontSize(15)
              .text('FOLTZ', 46, 27, { lineBreak: false });
            doc
              .fillColor('#242C38')
              .fontSize(11)
              .text('AVALIAÇÃO ANTROPOMÉTRICA', 146, 29, { lineBreak: false });
            doc.strokeColor('#DADFE6').moveTo(46, 55).lineTo(549, 55).stroke();
          }
          doc
            .font('Regular')
            .fontSize(8)
            .fillColor('#667085')
            .text(
              `Avaliação ${source.assessmentId} / versão ${source.version}  |  Modelo ${templateVersion}`,
              46,
              doc.page.height - 43,
              { width: 435, lineBreak: false },
            );
          doc.text(`${i + 1} / ${range.count}`, 495, doc.page.height - 43, {
            width: 54,
            align: 'right',
            lineBreak: false,
          });
          doc.page.margins.bottom = bottom;
        }
        if (Date.now() - started > 8000) throw new Error('PDF_TIMEOUT');
        doc.end();
      } catch (error) {
        fail(
          error instanceof Error ? error : new Error('PDF_GENERATION_FAILED'),
        );
      }
    });
  }
}
