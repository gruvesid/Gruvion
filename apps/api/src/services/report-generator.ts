import PDFDocument from 'pdfkit';
import SVGtoPDF from 'svg-to-pdfkit';

// ─── Gruve Logo SVG (inline) ───
const GRUVE_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="77" height="20" viewBox="0 0 77 20" fill="none">
  <g clip-path="url(#clip0_7368_4427)">
    <path d="M25.5893 16.8476L25.3416 16.0577C25.2129 15.6461 25.4235 15.3516 25.8643 15.3516H28.2536C29.9348 15.3516 30.9822 14.314 30.9822 12.4241V8.1839C30.9822 6.04625 29.6676 4.87991 27.9688 4.87991C26.27 4.87991 24.9554 6.10867 24.9554 7.91864C24.9554 9.72862 26.1861 11.1212 28.3277 11.1212H29.0532C29.4297 11.1212 29.6306 11.3689 29.5135 11.7629L29.2463 12.6347C29.1449 12.9643 28.9518 13.0931 28.6222 13.0931H28.0995C25.6829 13.0931 22.8529 11.367 22.8529 7.9362C22.8529 4.50543 25.0764 2.88855 27.9903 2.88855C30.9042 2.88855 33.0711 4.87991 33.0711 8.12734V12.4319C33.0711 15.5233 31.1148 17.3586 28.2848 17.3586H26.2447C25.9131 17.3586 25.6829 17.1928 25.601 16.8632L25.5913 16.8456L25.5893 16.8476Z" fill="#1a1a2e"/>
    <path d="M39.8312 3.1109H41.8616C42.2555 3.1109 42.4857 3.3391 42.4857 3.73503V4.45863C42.4857 4.85456 42.2555 5.08276 41.8616 5.08276H40.0516C39.1134 5.08276 37.9842 5.60547 37.9842 6.80887V12.4611C37.9842 12.8571 37.754 13.0853 37.36 13.0853H36.5233C36.1293 13.0853 35.8992 12.8571 35.8992 12.4611V6.66064C35.8992 4.50544 37.6175 3.1109 39.8234 3.1109H39.8312Z" fill="#1a1a2e"/>
    <path d="M44.4439 3.73503C44.4439 3.3391 44.6741 3.1109 45.068 3.1109H45.9048C46.2987 3.1109 46.5289 3.3391 46.5289 3.73503V8.69881C46.5289 10.3235 47.4475 11.3143 48.8811 11.3143C50.3146 11.3143 51.2333 10.3137 51.2333 8.69881V3.73503C51.2333 3.3391 51.4615 3.1109 51.8574 3.1109H52.6922C53.0881 3.1109 53.3163 3.3391 53.3163 3.73503V8.69881C53.3163 11.5249 51.5258 13.3154 48.8869 13.3154C46.248 13.3154 44.4576 11.5249 44.4576 8.69881V3.73503H44.44H44.4439Z" fill="#1a1a2e"/>
    <path d="M59.5478 12.82L55.6704 3.84622C55.4598 3.40543 55.6529 3.12067 56.1307 3.12067H57.0864C57.418 3.12067 57.6481 3.24939 57.7944 3.56146L60.3202 9.60966L62.8655 3.56146C63.0117 3.24939 63.2146 3.12067 63.5715 3.12067H64.4453C64.9231 3.12067 65.1065 3.41518 64.9056 3.84622L60.9814 12.82C60.8995 13.0307 60.5035 13.1145 60.2753 13.1145C60.0471 13.1145 59.659 13.0307 59.5498 12.82H59.5478Z" fill="#1a1a2e"/>
    <path d="M66.5225 7.93814C66.5225 5.15686 68.5801 2.89049 71.5584 2.89049C74.4255 2.87294 77.3179 5.00083 76.3915 7.13847C75.9683 8.12147 75.6094 8.58762 74.6166 9.54332C74.3046 9.81832 74.1485 9.97436 73.8365 9.97436H72.6682C72.1903 9.97436 72.0987 9.62523 72.44 9.28586C72.9822 8.7534 73.6336 7.99275 74.1856 7.17553C75.0028 5.96433 73.1012 4.88185 71.5662 4.88185C70.0312 4.88185 68.6543 6.25884 68.6543 7.92058C68.6543 9.58233 69.885 11.1231 72.3756 11.1231H76.4364C76.8772 11.1231 77.0976 11.4177 76.961 11.8311L76.7309 12.5547C76.6295 12.9312 76.3818 13.097 75.978 13.097H72.1474C68.7557 13.097 66.5244 10.8111 66.5244 7.94008L66.5225 7.93814Z" fill="#1a1a2e"/>
    <path d="M12.3402 16.7013H10.1363C9.93341 16.7013 9.76958 16.5355 9.76958 16.3346L9.6311 15.2795C9.6311 15.0766 9.79688 14.9128 9.99777 14.9128H12.2856C14.4447 14.9498 15.7027 13.0677 15.6578 11.0295C15.6208 9.48872 14.2438 7.85428 12.5333 7.81722C11.2012 7.78992 9.78518 7.74311 9.1708 9.30343C9.13374 9.3951 9.11619 9.48677 9.09669 9.57844V9.60574C9.06938 9.71496 9.05963 9.71496 9.04988 9.82614C9.02257 10.0836 9.05963 10.2669 8.60908 10.2474L7.77236 10.265C7.61633 10.265 7.4876 10.2474 7.37643 10.1558C7.30231 10.1011 7.26526 9.93536 7.26526 9.81639L7.29256 9.52187V9.48482C7.4954 8.35748 7.7158 8.01616 8.17414 7.43884C8.9465 6.46559 10.2689 6.01505 12.5118 6.00725C15.3594 6.00725 17.3625 8.38284 17.3722 11.0549C17.3898 14.3218 15.7924 16.6428 12.3363 16.7169V16.6994L12.3402 16.7013ZM2.53553 8.84703C2.52577 5.58011 4.11535 3.25913 7.57147 3.18501H9.70326C9.95096 3.18501 10.1538 3.38785 10.1538 3.6336L10.2923 4.53274C10.2923 4.78044 10.0894 4.98328 9.84174 4.98328H7.63583C5.47674 4.94623 4.21872 6.81861 4.26358 8.86459C4.30064 10.4054 5.67763 11.9287 7.38813 11.9657C8.72026 11.993 10.1363 12.1491 10.7506 10.5887L10.7877 10.4971L10.8423 10.2221C10.8599 10.1304 10.8794 10.0309 10.8794 9.93731C10.8969 9.74422 10.9437 9.62525 11.3104 9.6428L12.1471 9.62525C12.2953 9.62525 12.4319 9.6428 12.5509 9.73447C12.625 9.78908 12.6796 9.90805 12.6796 10.029L12.6425 10.3859C12.4397 11.5327 12.2193 11.8721 11.7512 12.4514C10.9788 13.4246 9.65645 13.7621 7.41349 13.7738C4.5659 13.7738 2.56283 11.5074 2.55308 8.84508H2.53553V8.84703ZM18.1563 0H1.75536C0.789914 0 0 0.789914 0 1.75341V18.1232C0 19.0964 0.789914 19.8766 1.75536 19.8766H18.1466C19.1198 19.8766 19.9019 19.0867 19.9019 18.1232V1.75341C19.9019 0.780162 19.112 0 18.1466 0H18.1563Z" fill="#1a1a2e"/>
  </g>
  <defs>
    <clipPath id="clip0_7368_4427">
      <rect width="77" height="19.8766" fill="white"/>
    </clipPath>
  </defs>
</svg>`;

// ─── Colors ───
const COLORS = {
  primary: '#1a1a2e',
  accent: '#0f766e',
  accentLight: '#e0f2fe',
  headerBg: '#f8fafc',
  tableBorder: '#e2e8f0',
  tableHeaderBg: '#f1f5f9',
  text: '#1e293b',
  textMuted: '#64748b',
  white: '#ffffff',
  success: '#16a34a',
  warning: '#d97706',
  danger: '#dc2626',
  info: '#2563eb',
};

// ─── Target CRM labels ───
const TARGET_CRM_LABELS: Record<string, string> = {
  dynamics365: 'Microsoft Dynamics 365',
  hubspot: 'HubSpot CRM',
  zoho: 'Zoho CRM',
  pipedrive: 'Pipedrive',
  freshsales: 'Freshsales',
};

// ─── Effort Estimation Multipliers (hours per component) ───
const EFFORT_MULTIPLIERS: Record<string, { low: number; mid: number; high: number; label: string; description: string }> = {
  objects: { low: 1.0, mid: 1.5, high: 2.0, label: 'Object & Field Mapping', description: 'Schema design, field mapping, data type conversion' },
  customFields: { low: 0.15, mid: 0.25, high: 0.5, label: 'Custom Field Migration', description: 'Field creation, validation, formula conversion' },
  apexClasses: { low: 2.0, mid: 4.0, high: 8.0, label: 'Apex Class Conversion', description: 'Business logic rewrite, unit testing, integration' },
  apexTriggers: { low: 3.0, mid: 5.0, high: 8.0, label: 'Apex Trigger Conversion', description: 'Event handler rewrite, plugin registration' },
  flows: { low: 1.0, mid: 2.0, high: 4.0, label: 'Flow/Process Migration', description: 'Workflow automation conversion and testing' },
  validationRules: { low: 0.5, mid: 0.75, high: 1.5, label: 'Validation Rule Migration', description: 'Business rule conversion, error message mapping' },
  lwcComponents: { low: 4.0, mid: 6.0, high: 10.0, label: 'LWC Component Conversion', description: 'UI component rewrite, styling, state management' },
  auraComponents: { low: 3.0, mid: 5.0, high: 8.0, label: 'Aura Component Conversion', description: 'Legacy UI component migration' },
};

const BUFFER_PERCENTAGE = 0.20; // 20% buffer for testing/integration

interface OrgInfo {
  orgName: string;
  orgId: string;
  instanceUrl: string;
  targetCrmId: string | null;
  extractedAt?: string;
}

interface MetadataCounts {
  objectCount: number;
  fieldCount: number;
  apexClassCount: number;
  triggerCount: number;
  flowCount: number;
  validationRuleCount: number;
  lwcCount: number;
  auraCount: number;
}

export async function generateMigrationReport(
  orgInfo: OrgInfo,
  counts: MetadataCounts,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({
      size: 'A4',
      bufferPages: true,
      margins: { top: 60, bottom: 60, left: 50, right: 50 },
      info: {
        Title: `Migration Assessment Report - ${orgInfo.orgName || orgInfo.orgId}`,
        Author: 'Gruve - Gruveon Platform',
        Subject: 'Salesforce to CRM Migration Assessment',
      },
    });

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const targetCrmLabel = orgInfo.targetCrmId ? TARGET_CRM_LABELS[orgInfo.targetCrmId] || orgInfo.targetCrmId : 'Not specified';

    // Calculate efforts
    const efforts = calculateEfforts(counts);
    const complexity = getComplexityScore(efforts.totalMid);

    // ─── PAGE 1: Cover + Executive Summary ───
    renderHeader(doc, pageWidth);
    renderExecutiveSummary(doc, pageWidth, orgInfo, targetCrmLabel, counts, efforts, complexity);
    renderOrgOverview(doc, pageWidth, orgInfo, targetCrmLabel);

    // ─── Component Inventory ───
    doc.moveDown(1.5);
    renderComponentInventory(doc, pageWidth, counts);

    // ─── PAGE 2: Effort Estimation ───
    doc.addPage();
    renderHeader(doc, pageWidth);
    renderEffortEstimation(doc, pageWidth, counts, efforts);

    // ─── Complexity Assessment ───
    doc.moveDown(1.5);
    renderComplexityAssessment(doc, pageWidth, complexity, efforts);

    // ─── Key Challenges ───
    doc.moveDown(1.5);
    renderChallenges(doc, pageWidth, counts, targetCrmLabel);

    // ─── PAGE 3: Recommendations ───
    doc.addPage();
    renderHeader(doc, pageWidth);
    renderRecommendations(doc, pageWidth, counts, targetCrmLabel, complexity);

    // ─── Footer on all pages ───
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      renderFooter(doc, pageWidth, i + 1, pages.count);
    }

    doc.end();
  });
}

// ─── Helper: Render Header ───
function renderHeader(doc: PDFKit.PDFDocument, pageWidth: number) {
  const startY = doc.page.margins.top - 30;

  // Logo
  try {
    SVGtoPDF(doc, GRUVE_LOGO_SVG, doc.page.margins.left, startY - 5, {
      width: 90,
      height: 24,
      preserveAspectRatio: 'xMinYMid meet',
    });
  } catch {
    // Fallback: text logo if SVG rendering fails
    doc.fontSize(14).font('Helvetica-Bold').fillColor(COLORS.primary)
      .text('GRUVE', doc.page.margins.left, startY, { continued: false });
  }

  // Title on right
  doc.fontSize(9).font('Helvetica').fillColor(COLORS.textMuted)
    .text('Migration Assessment Report', doc.page.margins.left + pageWidth - 180, startY + 4, {
      width: 180,
      align: 'right',
    });

  // Divider line
  doc.moveTo(doc.page.margins.left, startY + 25)
    .lineTo(doc.page.margins.left + pageWidth, startY + 25)
    .strokeColor(COLORS.tableBorder)
    .lineWidth(1)
    .stroke();

  doc.y = startY + 40;
}

// ─── Helper: Render Executive Summary ───
function renderExecutiveSummary(
  doc: PDFKit.PDFDocument,
  pageWidth: number,
  orgInfo: OrgInfo,
  targetCrmLabel: string,
  counts: MetadataCounts,
  efforts: EffortResult,
  complexity: ComplexityResult,
) {
  const totalComponents = counts.objectCount + counts.apexClassCount + counts.triggerCount +
    counts.flowCount + counts.validationRuleCount + counts.lwcCount + counts.auraCount;

  doc.fontSize(18).font('Helvetica-Bold').fillColor(COLORS.primary)
    .text('Migration Assessment Report', { align: 'center' });
  doc.moveDown(0.3);
  doc.fontSize(11).font('Helvetica').fillColor(COLORS.textMuted)
    .text(`${orgInfo.orgName || orgInfo.orgId}`, { align: 'center' });
  doc.moveDown(0.2);
  doc.fontSize(9).font('Helvetica').fillColor(COLORS.textMuted)
    .text(`Generated on ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`, { align: 'center' });

  doc.moveDown(1.5);

  // Summary box
  const boxY = doc.y;
  const boxHeight = 80;
  doc.roundedRect(doc.page.margins.left, boxY, pageWidth, boxHeight, 4)
    .fillColor('#f0fdf4').fill();
  doc.roundedRect(doc.page.margins.left, boxY, pageWidth, boxHeight, 4)
    .strokeColor('#bbf7d0').lineWidth(1).stroke();

  doc.fontSize(10).font('Helvetica-Bold').fillColor(COLORS.primary)
    .text('Executive Summary', doc.page.margins.left + 15, boxY + 12);

  doc.fontSize(9).font('Helvetica').fillColor(COLORS.text)
    .text(
      `This assessment analyzes the Salesforce org "${orgInfo.orgName || orgInfo.orgId}" for migration to ${targetCrmLabel}. ` +
      `The org contains ${totalComponents} components across ${counts.objectCount} objects, ` +
      `${counts.apexClassCount} Apex classes, ${counts.flowCount} flows, and ${counts.lwcCount + counts.auraCount} UI components. ` +
      `The estimated migration effort is ${efforts.totalMid.toFixed(0)} hours (mid-range), ` +
      `with a complexity rating of "${complexity.label}".`,
      doc.page.margins.left + 15, boxY + 30, { width: pageWidth - 30 }
    );

  doc.y = boxY + boxHeight + 10;
}

// ─── Helper: Render Org Overview ───
function renderOrgOverview(doc: PDFKit.PDFDocument, pageWidth: number, orgInfo: OrgInfo, targetCrmLabel: string) {
  doc.moveDown(1);
  sectionTitle(doc, 'Organization Overview');

  const tableData = [
    ['Org Name', orgInfo.orgName || 'N/A'],
    ['Salesforce Org ID', orgInfo.orgId],
    ['Instance URL', orgInfo.instanceUrl],
    ['Target CRM', targetCrmLabel],
    ['Extraction Date', orgInfo.extractedAt ? new Date(orgInfo.extractedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : 'N/A'],
  ];

  const colWidths = [pageWidth * 0.3, pageWidth * 0.7];
  const rowHeight = 24;
  let y = doc.y + 5;

  for (const [label, value] of tableData) {
    // Alternating background
    if (tableData.indexOf([label, value] as any) % 2 === 0) {
      doc.rect(doc.page.margins.left, y, pageWidth, rowHeight).fillColor(COLORS.headerBg).fill();
    }

    doc.fontSize(9).font('Helvetica-Bold').fillColor(COLORS.text)
      .text(label, doc.page.margins.left + 10, y + 7, { width: colWidths[0] });
    doc.fontSize(9).font('Helvetica').fillColor(COLORS.text)
      .text(value, doc.page.margins.left + colWidths[0], y + 7, { width: colWidths[1] });
    y += rowHeight;
  }

  doc.y = y;
}

// ─── Helper: Render Component Inventory ───
function renderComponentInventory(doc: PDFKit.PDFDocument, pageWidth: number, counts: MetadataCounts) {
  sectionTitle(doc, 'Component Inventory');

  const headers = ['Component Type', 'Count', 'Description'];
  const colWidths = [pageWidth * 0.25, pageWidth * 0.12, pageWidth * 0.63];
  const rows = [
    ['Objects', counts.objectCount, 'Standard and custom objects with field definitions'],
    ['Custom Fields', counts.fieldCount, 'Custom fields across all objects'],
    ['Apex Classes', counts.apexClassCount, 'Business logic, controllers, utilities, test classes'],
    ['Apex Triggers', counts.triggerCount, 'Event-driven automation on object operations'],
    ['Flows', counts.flowCount, 'Screen flows, record-triggered flows, auto-launched flows'],
    ['Validation Rules', counts.validationRuleCount, 'Data integrity rules with error messages'],
    ['LWC Components', counts.lwcCount, 'Lightning Web Components (modern UI framework)'],
    ['Aura Components', counts.auraCount, 'Aura Components (legacy Lightning framework)'],
  ];

  renderTable(doc, pageWidth, headers, rows, colWidths);
}

// ─── Helper: Render Effort Estimation ───
function renderEffortEstimation(doc: PDFKit.PDFDocument, pageWidth: number, counts: MetadataCounts, efforts: EffortResult) {
  sectionTitle(doc, 'Migration Effort Estimation');

  doc.fontSize(8).font('Helvetica').fillColor(COLORS.textMuted)
    .text('Estimates based on industry benchmarks for Salesforce-to-CRM migrations. Low = simple components, High = complex/heavily customized.', {
      width: pageWidth,
    });
  doc.moveDown(0.5);

  const headers = ['Component', 'Count', 'Low (hrs)', 'Mid (hrs)', 'High (hrs)'];
  const colWidths = [pageWidth * 0.32, pageWidth * 0.12, pageWidth * 0.17, pageWidth * 0.17, pageWidth * 0.22];

  const countMap: Record<string, number> = {
    objects: counts.objectCount,
    customFields: counts.fieldCount,
    apexClasses: counts.apexClassCount,
    apexTriggers: counts.triggerCount,
    flows: counts.flowCount,
    validationRules: counts.validationRuleCount,
    lwcComponents: counts.lwcCount,
    auraComponents: counts.auraCount,
  };

  const rows: [string, number, string, string, string][] = [];
  for (const [key, mult] of Object.entries(EFFORT_MULTIPLIERS)) {
    const count = countMap[key] || 0;
    if (count === 0) continue;
    rows.push([
      mult.label,
      count,
      (count * mult.low).toFixed(1),
      (count * mult.mid).toFixed(1),
      (count * mult.high).toFixed(1),
    ]);
  }

  // Subtotal
  rows.push(['Subtotal', 0 as any, efforts.totalLow.toFixed(1), efforts.totalMid.toFixed(1), efforts.totalHigh.toFixed(1)]);
  // Buffer
  rows.push([`Buffer (${(BUFFER_PERCENTAGE * 100).toFixed(0)}% testing & integration)`, '' as any,
    (efforts.totalLow * BUFFER_PERCENTAGE).toFixed(1),
    (efforts.totalMid * BUFFER_PERCENTAGE).toFixed(1),
    (efforts.totalHigh * BUFFER_PERCENTAGE).toFixed(1),
  ]);
  // Total
  rows.push(['TOTAL ESTIMATED EFFORT', '' as any,
    efforts.grandTotalLow.toFixed(1),
    efforts.grandTotalMid.toFixed(1),
    efforts.grandTotalHigh.toFixed(1),
  ]);

  renderTable(doc, pageWidth, headers, rows, colWidths, { highlightLastRows: 3 });
}

// ─── Helper: Render Complexity Assessment ───
function renderComplexityAssessment(doc: PDFKit.PDFDocument, pageWidth: number, complexity: ComplexityResult, efforts: EffortResult) {
  sectionTitle(doc, 'Complexity Assessment');

  // Complexity badge
  const badgeWidth = 140;
  const badgeHeight = 32;
  const badgeX = doc.page.margins.left;
  const badgeY = doc.y + 5;

  doc.roundedRect(badgeX, badgeY, badgeWidth, badgeHeight, 4)
    .fillColor(complexity.color).fill();
  doc.fontSize(12).font('Helvetica-Bold').fillColor(COLORS.white)
    .text(complexity.label, badgeX, badgeY + 9, { width: badgeWidth, align: 'center' });

  // Description
  doc.fontSize(9).font('Helvetica').fillColor(COLORS.text)
    .text(complexity.description, badgeX + badgeWidth + 15, badgeY + 4, {
      width: pageWidth - badgeWidth - 15,
    });

  doc.y = badgeY + badgeHeight + 15;

  // Effort range summary
  doc.fontSize(9).font('Helvetica').fillColor(COLORS.text)
    .text(`Estimated total effort: ${efforts.grandTotalLow.toFixed(0)} - ${efforts.grandTotalHigh.toFixed(0)} hours`, {
      continued: true,
    })
    .text(` (${(efforts.grandTotalLow / 40).toFixed(1)} - ${(efforts.grandTotalHigh / 40).toFixed(1)} person-weeks)`, {
      continued: false,
    });
}

// ─── Helper: Render Challenges ───
function renderChallenges(doc: PDFKit.PDFDocument, pageWidth: number, counts: MetadataCounts, targetCrmLabel: string) {
  sectionTitle(doc, 'Key Challenges & Risks');

  const challenges: string[] = [];

  if (counts.apexClassCount > 0) {
    challenges.push(
      `Apex Code Conversion (${counts.apexClassCount} classes): Apex business logic requires manual review and rewrite. ` +
      `Automated conversion provides a starting point but human validation is essential for complex logic, governor limit workarounds, and SOQL queries.`
    );
  }
  if (counts.triggerCount > 0) {
    challenges.push(
      `Trigger Migration (${counts.triggerCount} triggers): Salesforce triggers need to be converted to the target platform's event system. ` +
      `Execution order, bulkification patterns, and recursion guards require careful re-implementation.`
    );
  }
  if (counts.flowCount > 0) {
    const target = targetCrmLabel.includes('Dynamics') ? 'Power Automate cloud flows' :
      targetCrmLabel.includes('HubSpot') ? 'HubSpot Workflows' : 'the target automation engine';
    challenges.push(
      `Flow Migration (${counts.flowCount} flows): Salesforce Flows must be mapped to ${target}. ` +
      `Screen flows, record-triggered flows, and scheduled flows each require different migration approaches.`
    );
  }
  if (counts.lwcCount > 0 || counts.auraCount > 0) {
    const total = counts.lwcCount + counts.auraCount;
    const target = targetCrmLabel.includes('Dynamics') ? 'PCF (PowerApps Component Framework) controls or React components' :
      'the target platform\'s UI framework';
    challenges.push(
      `UI Component Rewrite (${total} components): Lightning components (LWC/Aura) must be rebuilt as ${target}. ` +
      `This involves complete UI/UX redesign, not just code translation.`
    );
  }
  if (counts.validationRuleCount > 0) {
    challenges.push(
      `Validation Rule Conversion (${counts.validationRuleCount} rules): Formula-based validation rules need to be ` +
      `converted to the target platform's validation mechanism. Complex cross-object formulas may require custom code.`
    );
  }
  if (counts.objectCount > 50) {
    challenges.push(
      `Large Schema (${counts.objectCount} objects): A large number of objects increases migration complexity. ` +
      `Data migration, relationship preservation, and field-level security need careful planning.`
    );
  }

  challenges.push(
    'Data Migration: Historical data must be migrated with referential integrity. Consider data volume, ' +
    'transformation rules, and rollback strategy.'
  );
  challenges.push(
    'User Adoption & Training: End users will need training on the new platform. Plan for UAT (User Acceptance Testing) ' +
    'and phased rollout to minimize business disruption.'
  );

  let y = doc.y + 5;
  for (let i = 0; i < challenges.length; i++) {
    if (y > doc.page.height - 100) {
      doc.addPage();
      renderHeader(doc, pageWidth);
      y = doc.y;
    }

    // Bullet
    doc.circle(doc.page.margins.left + 6, y + 5, 2.5).fillColor(COLORS.accent).fill();
    doc.fontSize(8.5).font('Helvetica').fillColor(COLORS.text)
      .text(challenges[i], doc.page.margins.left + 16, y, { width: pageWidth - 16 });
    y = doc.y + 8;
  }

  doc.y = y;
}

// ─── Helper: Render Recommendations ───
function renderRecommendations(doc: PDFKit.PDFDocument, pageWidth: number, counts: MetadataCounts, targetCrmLabel: string, complexity: ComplexityResult) {
  sectionTitle(doc, 'Recommendations');

  const recs: { title: string; body: string }[] = [];

  recs.push({
    title: 'Phased Migration Approach',
    body: complexity.label === 'Enterprise' || complexity.label === 'Complex'
      ? 'Given the complexity, adopt a phased migration strategy. Start with core objects and data migration, ' +
        'followed by business logic (Apex), then UI components, and finally automation (Flows). Each phase should include thorough testing.'
      : 'Adopt a structured migration plan: start with schema and data migration, then business logic, and finally UI/UX. ' +
        'Even for smaller orgs, a phased approach reduces risk.',
  });

  if (counts.apexClassCount > 0) {
    recs.push({
      title: 'Code Conversion Strategy',
      body: `Use the Orbit Code Converter for initial Apex-to-${targetCrmLabel.includes('Dynamics') ? 'C#' : 'target language'} conversion, ` +
        'then have developers review and optimize the generated code. Focus on test coverage — aim for 80%+ to catch conversion issues early.',
    });
  }

  recs.push({
    title: 'Data Migration Planning',
    body: 'Perform a data audit to identify data quality issues before migration. Create a mapping document for all objects and fields. ' +
      'Plan for incremental data migration with validation checkpoints. Always maintain a rollback plan.',
  });

  if (counts.flowCount > 0) {
    recs.push({
      title: 'Automation Mapping',
      body: `Document all Salesforce Flows and their business logic before converting. Map each flow type to its equivalent ` +
        `in ${targetCrmLabel}. Prioritize critical business processes and test extensively in a sandbox environment.`,
    });
  }

  recs.push({
    title: 'Testing & Validation',
    body: 'Establish a comprehensive test plan covering functional testing, integration testing, performance testing, and UAT. ' +
      'Create test scripts based on existing Salesforce workflows. Plan for parallel running of both systems during transition.',
  });

  recs.push({
    title: 'Change Management',
    body: 'Prepare end-user training materials and conduct training sessions before go-live. Identify power users as champions ' +
      'to support the transition. Plan for a support period post-migration to address issues quickly.',
  });

  let y = doc.y + 5;
  for (const rec of recs) {
    if (y > doc.page.height - 120) {
      doc.addPage();
      renderHeader(doc, pageWidth);
      y = doc.y;
    }

    // Number badge
    const idx = recs.indexOf(rec) + 1;
    doc.roundedRect(doc.page.margins.left, y, 20, 20, 3).fillColor(COLORS.accent).fill();
    doc.fontSize(10).font('Helvetica-Bold').fillColor(COLORS.white)
      .text(String(idx), doc.page.margins.left, y + 5, { width: 20, align: 'center' });

    doc.fontSize(10).font('Helvetica-Bold').fillColor(COLORS.primary)
      .text(rec.title, doc.page.margins.left + 28, y + 3);
    y += 22;
    doc.fontSize(8.5).font('Helvetica').fillColor(COLORS.text)
      .text(rec.body, doc.page.margins.left + 28, y, { width: pageWidth - 28 });
    y = doc.y + 12;
  }

  // ─── Disclaimer ───
  if (y > doc.page.height - 120) {
    doc.addPage();
    renderHeader(doc, pageWidth);
    y = doc.y;
  }
  doc.y = y + 10;
  const disclaimerY = doc.y;
  doc.roundedRect(doc.page.margins.left, disclaimerY, pageWidth, 50, 4)
    .fillColor('#fef3c7').fill();
  doc.roundedRect(doc.page.margins.left, disclaimerY, pageWidth, 50, 4)
    .strokeColor('#fde68a').lineWidth(1).stroke();
  doc.fontSize(8).font('Helvetica-Bold').fillColor(COLORS.text)
    .text('Disclaimer', doc.page.margins.left + 10, disclaimerY + 8);
  doc.fontSize(7.5).font('Helvetica').fillColor(COLORS.textMuted)
    .text(
      'This assessment is generated automatically based on metadata analysis. Actual migration effort may vary based on ' +
      'code complexity, data volume, third-party integrations, and organizational requirements. We recommend a detailed ' +
      'discovery workshop for precise estimation.',
      doc.page.margins.left + 10, disclaimerY + 22, { width: pageWidth - 20 }
    );
}

// ─── Helper: Render Footer ───
function renderFooter(doc: PDFKit.PDFDocument, pageWidth: number, pageNum: number, totalPages: number) {
  const y = doc.page.height - 40;
  doc.moveTo(doc.page.margins.left, y)
    .lineTo(doc.page.margins.left + pageWidth, y)
    .strokeColor(COLORS.tableBorder).lineWidth(0.5).stroke();

  doc.fontSize(7).font('Helvetica').fillColor(COLORS.textMuted)
    .text('Confidential — Prepared by Gruve | Gruveon Platform', doc.page.margins.left, y + 8, {
      width: pageWidth * 0.7,
    });
  doc.fontSize(7).font('Helvetica').fillColor(COLORS.textMuted)
    .text(`Page ${pageNum} of ${totalPages}`, doc.page.margins.left + pageWidth * 0.7, y + 8, {
      width: pageWidth * 0.3,
      align: 'right',
    });
}

// ─── Helper: Section Title ───
function sectionTitle(doc: PDFKit.PDFDocument, title: string) {
  doc.fontSize(13).font('Helvetica-Bold').fillColor(COLORS.primary).text(title);
  doc.moveTo(doc.x, doc.y + 2)
    .lineTo(doc.x + 50, doc.y + 2)
    .strokeColor(COLORS.accent).lineWidth(2).stroke();
  doc.moveDown(0.5);
}

// ─── Helper: Render Table ───
function renderTable(
  doc: PDFKit.PDFDocument,
  pageWidth: number,
  headers: string[],
  rows: any[][],
  colWidths: number[],
  options?: { highlightLastRows?: number }
) {
  const rowHeight = 22;
  let y = doc.y + 5;
  const x = doc.page.margins.left;

  // Header row
  doc.rect(x, y, pageWidth, rowHeight).fillColor(COLORS.primary).fill();
  let colX = x;
  for (let i = 0; i < headers.length; i++) {
    doc.fontSize(8).font('Helvetica-Bold').fillColor(COLORS.white)
      .text(headers[i], colX + 8, y + 7, { width: colWidths[i] - 16 });
    colX += colWidths[i];
  }
  y += rowHeight;

  // Data rows
  const highlightStart = options?.highlightLastRows ? rows.length - options.highlightLastRows : rows.length;

  for (let r = 0; r < rows.length; r++) {
    const isHighlight = r >= highlightStart;
    const isLast = r === rows.length - 1;

    // Background
    if (isLast && options?.highlightLastRows) {
      doc.rect(x, y, pageWidth, rowHeight).fillColor(COLORS.accent).fill();
    } else if (isHighlight) {
      doc.rect(x, y, pageWidth, rowHeight).fillColor(COLORS.tableHeaderBg).fill();
    } else if (r % 2 === 0) {
      doc.rect(x, y, pageWidth, rowHeight).fillColor(COLORS.headerBg).fill();
    }

    colX = x;
    for (let c = 0; c < rows[r].length; c++) {
      const val = String(rows[r][c] ?? '');
      const font = isHighlight ? 'Helvetica-Bold' : 'Helvetica';
      const color = isLast && options?.highlightLastRows ? COLORS.white : COLORS.text;
      doc.fontSize(8).font(font).fillColor(color)
        .text(val, colX + 8, y + 7, { width: colWidths[c] - 16 });
      colX += colWidths[c];
    }

    // Border
    doc.moveTo(x, y + rowHeight).lineTo(x + pageWidth, y + rowHeight)
      .strokeColor(COLORS.tableBorder).lineWidth(0.5).stroke();

    y += rowHeight;
  }

  doc.y = y;
}

// ─── Calculation Helpers ───
interface EffortResult {
  totalLow: number;
  totalMid: number;
  totalHigh: number;
  grandTotalLow: number;
  grandTotalMid: number;
  grandTotalHigh: number;
}

function calculateEfforts(counts: MetadataCounts): EffortResult {
  const countMap: Record<string, number> = {
    objects: counts.objectCount,
    customFields: counts.fieldCount,
    apexClasses: counts.apexClassCount,
    apexTriggers: counts.triggerCount,
    flows: counts.flowCount,
    validationRules: counts.validationRuleCount,
    lwcComponents: counts.lwcCount,
    auraComponents: counts.auraCount,
  };

  let totalLow = 0, totalMid = 0, totalHigh = 0;
  for (const [key, mult] of Object.entries(EFFORT_MULTIPLIERS)) {
    const count = countMap[key] || 0;
    totalLow += count * mult.low;
    totalMid += count * mult.mid;
    totalHigh += count * mult.high;
  }

  return {
    totalLow,
    totalMid,
    totalHigh,
    grandTotalLow: totalLow * (1 + BUFFER_PERCENTAGE),
    grandTotalMid: totalMid * (1 + BUFFER_PERCENTAGE),
    grandTotalHigh: totalHigh * (1 + BUFFER_PERCENTAGE),
  };
}

interface ComplexityResult {
  label: string;
  color: string;
  description: string;
}

function getComplexityScore(midEstimate: number): ComplexityResult {
  if (midEstimate < 100) {
    return {
      label: 'Simple',
      color: COLORS.success,
      description: 'Small-scale migration with limited customization. Can typically be completed by a small team in a few weeks. ' +
        'Low risk with straightforward component mapping.',
    };
  }
  if (midEstimate < 500) {
    return {
      label: 'Moderate',
      color: COLORS.warning,
      description: 'Medium-scale migration with moderate customization. Requires dedicated team and structured project plan. ' +
        'Some components need careful manual review and testing.',
    };
  }
  if (midEstimate < 2000) {
    return {
      label: 'Complex',
      color: '#ea580c',
      description: 'Large-scale migration with significant customization. Requires experienced team, phased approach, and robust ' +
        'testing strategy. High attention to business logic conversion and data integrity.',
    };
  }
  return {
    label: 'Enterprise',
    color: COLORS.danger,
    description: 'Enterprise-grade migration requiring dedicated program management. Must be broken into multiple phases with ' +
      'parallel workstreams. Recommend detailed discovery, POC, and iterative delivery.',
  };
}
