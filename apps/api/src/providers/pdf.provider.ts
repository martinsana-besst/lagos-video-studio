/**
 * Provedor de extração de texto por página e geração de PDFs de demonstração da plataforma Lagos.
 * Utiliza `unpdf` para extrair o conteúdo textual página a página garantindo rastreabilidade
 * e `pdf-lib` para gerar relatórios de exemplo (mensal FEBRABAN e diário).
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';

/**
 * Representa o texto normalizado extraído de uma página específica de um PDF.
 */
export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

/**
 * Resultado completo da extração de páginas de um arquivo PDF.
 */
export interface PdfExtractionResult {
  pageCount: number;
  pages: ExtractedPdfPage[];
}

/**
 * Contrato de provedor para extração estruturada de texto a partir de buffers PDF.
 */
export interface PdfProvider {
  extractPages(pdfBuffer: Buffer): Promise<PdfExtractionResult>;
}

/**
 * Implementação de `PdfProvider` baseada em `unpdf` com normalização de espaços por página.
 */
export class UnpdfProvider implements PdfProvider {
  /**
   * Extrai o texto de cada página do PDF preservando a numeração original (base 1).
   */
  async extractPages(pdfBuffer: Buffer): Promise<PdfExtractionResult> {
    const uint8 = new Uint8Array(pdfBuffer);
    const pdf = await getDocumentProxy(uint8);
    const { totalPages, text } = await extractText(pdf, { mergePages: false });

    const pageTexts = Array.isArray(text) ? text : [String(text ?? '')];
    const pages: ExtractedPdfPage[] = pageTexts.map((pageText, idx) => ({
      pageNumber: idx + 1,
      text: String(pageText || '').replace(/\s+/g, ' ').trim(),
    }));

    return {
      pageCount: totalPages || pages.length,
      pages,
    };
  }
}

/**
 * Gera um PDF mensal realista da FEBRABAN (Setembro 2026) usando pdf-lib
 * para testes ponta a ponta e carregamento de demonstração em 1 clique.
 */
export async function generateSampleFebrabanMonthlyPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  const pagesContent = [
    {
      title: 'FEBRABAN - Relatorio Mensal de Midia (Setembro 2026)',
      lines: [
        'Periodo analisado: 01-30 set. 2026',
        'Contexto: Monitoramento mensal consolidado de imprensa, portais e redes sociais.',
        'Documento validado para roteirizacao executiva e acompanhamento institucional.',
      ],
    },
    {
      title: 'Pagina 02 - Sumario Executivo e Indicadores Consolidados',
      lines: [
        'Volume de mencoes: 1.240 publicacoes (+12% frente ao mes anterior).',
        'Alcance estimado: 8,4 milhoes de impactos totais no periodo analisado.',
        'Periodo analisado: 01-30 set. 2026.',
        'Destaque para pautas de credito consignado, PIX e seguranca bancaria.',
      ],
    },
    {
      title: 'Pagina 03 - Comparacao entre Canais (Online x Offline)',
      lines: [
        'Mencoes Online & Portais: 68% da cobertura mensal concentrada em portais economicos.',
        'Midia Offline (TV, Radio e Impresso): 32% da cobertura nacional.',
        'Os canais digitais ampliaram o alcance sobre educacao financeira.',
      ],
    },
    {
      title: 'Pagina 04 - Distribuicao de Sentimento da Cobertura',
      lines: [
        'Sentimento Positivo: 24% das publicacoes analisadas.',
        'Sentimento Neutro: 64% com foco informativo e regulatorio.',
        'Sentimento Negativo: 12% concentrado em questionamentos sobre tarifas e juros.',
      ],
    },
    {
      title: 'Pagina 05 - Alertas Criticos e Porta-Vozes',
      lines: [
        'Alerta Critico 01: Debate sobre teto de juros no credito consignado exige resposta rapida.',
        'Alerta Critico 02: Aumento de buscas sobre golpes digitais requer reforco educativo.',
        'Porta-voz destaque: Isaac Sidney em agenda institucional sobre credito sustentavel.',
      ],
    },
    {
      title: 'Pagina 06 - Ranking de Cobertura dos Principais Bancos',
      lines: [
        'Ranking top bancos no periodo: Banco do Brasil 31%, Itau 24%, Bradesco 19%, Santander 14%, Caixa 12%.',
        'Recomendacao: manter cadencia mensal e reforcar identidade institucional FEBRABAN + Lagos.',
      ],
    },
  ];

  for (const pageSpec of pagesContent) {
    const page = doc.addPage([595, 842]);
    page.drawText(pageSpec.title, {
      x: 48,
      y: 770,
      size: 16,
      font: fontBold,
      color: rgb(0.1, 0.12, 0.42),
    });

    let y = 720;
    for (const line of pageSpec.lines) {
      page.drawText(line, {
        x: 48,
        y,
        size: 11.5,
        font: fontRegular,
        color: rgb(0.12, 0.15, 0.2),
      });
      y -= 28;
    }
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

/**
 * Gera um PDF diário sintético parametrizado para testes de consolidação semanal e demonstrações.
 */
export async function generateSampleDailyPdf(params: {
  clientName: string;
  dayOfWeek: number;
  dayLabel: string;
  dateStr: string;
  mentions: number;
  positivePct: number;
  neutralPct: number;
  negativePct: number;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  const page = doc.addPage([595, 842]);
  page.drawText(`${params.clientName} - Relatorio Diario (${params.dayLabel})`, {
    x: 48,
    y: 770,
    size: 16,
    font: fontBold,
    color: rgb(0.1, 0.12, 0.42),
  });

  const lines = [
    `Periodo analisado: ${params.dateStr} (${params.dayLabel}).`,
    `Volume de mencoes: ${params.mentions} publicacoes (+5%).`,
    `Alcance estimado: 1,4 milhoes de impactos no dia.`,
    `Mencoes Online & Portais: 70%.`,
    `Midia Offline (TV, Radio e Impresso): 30%.`,
    `Sentimento Positivo: ${params.positivePct}%.`,
    `Sentimento Neutro: ${params.neutralPct}%.`,
    `Sentimento Negativo: ${params.negativePct}%.`,
  ];

  let y = 720;
  for (const line of lines) {
    page.drawText(line, {
      x: 48,
      y,
      size: 12,
      font: fontRegular,
      color: rgb(0.12, 0.15, 0.2),
    });
    y -= 28;
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}
