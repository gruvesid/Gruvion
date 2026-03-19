/**
 * Pulse PDF Export — generates a PDF report for a project.
 */
import PDFDocument from 'pdfkit';

export interface PdfExportData {
  projectName: string;
  exportedAt: string;
  health: { score: string; scoreNumeric: number; factors?: Record<string, number>; computedAt?: string } | null;
  summary: {
    periodStart: string;
    periodEnd: string;
    summaryText: string;
    riskThemes: string[];
    suggestedActions: string[];
    createdAt?: string;
  } | null;
  signalCounts: Record<string, number>;
  emailCount: number;
}

export function buildPdfBuffer(data: PdfExportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const addSpace = (n = 12) => {
      doc.moveDown(n / 12);
    };

    doc.fontSize(20).font('Helvetica-Bold').text('Gruveon Pulse Report', { align: 'center' });
    addSpace(1);
    doc.fontSize(14).font('Helvetica-Bold').text(data.projectName, { align: 'center' });
    doc.fontSize(10).font('Helvetica').text(`Exported: ${data.exportedAt}`, { align: 'center' });
    addSpace(2);

    doc.fontSize(12).font('Helvetica-Bold').text('Health Status');
    doc.font('Helvetica');
    if (data.health) {
      const scoreColor = data.health.score === 'green' ? '#059669' : data.health.score === 'amber' ? '#d97706' : '#dc2626';
      doc.fontSize(11).fillColor(scoreColor).text(`Status: ${data.health.score.toUpperCase()}`);
      doc.fillColor('#000000');
      if (data.health.computedAt) {
        doc.fontSize(9).text(`Computed: ${data.health.computedAt}`);
      }
      if (data.health.factors && Object.keys(data.health.factors).length > 0) {
        doc.fontSize(9).text('Factors: ' + Object.entries(data.health.factors)
          .map(([k, v]) => `${k}=${Number(v).toFixed(2)}`).join(', '));
      }
    } else {
      doc.fontSize(10).text('No health data available.');
    }
    addSpace(2);

    doc.fontSize(12).font('Helvetica-Bold').text('Summary');
    doc.font('Helvetica');
    if (data.summary) {
      doc.fontSize(9).text(`Period: ${data.summary.periodStart} — ${data.summary.periodEnd}`);
      addSpace(0.5);
      doc.fontSize(10).text(data.summary.summaryText, { align: 'justify', lineGap: 2 });
      if (data.summary.riskThemes?.length) {
        addSpace(0.5);
        doc.fontSize(10).font('Helvetica-Bold').text('Risk themes:');
        doc.font('Helvetica');
        data.summary.riskThemes.forEach((t) => doc.fontSize(9).text(`• ${t}`));
      }
      if (data.summary.suggestedActions?.length) {
        addSpace(0.5);
        doc.fontSize(10).font('Helvetica-Bold').text('Suggested actions:');
        doc.font('Helvetica');
        data.summary.suggestedActions.forEach((a) => doc.fontSize(9).text(`• ${a}`));
      }
    } else {
      doc.fontSize(10).text('No executive summary available. Generate one from the project detail page.');
    }
    addSpace(2);

    doc.fontSize(12).font('Helvetica-Bold').text('Overview');
    doc.font('Helvetica');
    doc.fontSize(10).text(`Emails ingested: ${data.emailCount}`);
    const sigEntries = Object.entries(data.signalCounts);
    if (sigEntries.length) {
      doc.text(`Signals: ${sigEntries.map(([t, c]) => `${t} (${c})`).join(', ')}`);
    }
    doc.end();
  });
}
