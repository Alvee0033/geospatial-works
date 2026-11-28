import { TeamMember } from '../../entities/team-member.entity';

interface PdfLine {
  text: string;
  bold?: boolean;
  size?: number;
  spaceAfter?: number;
}

function toAsciiWinAnsi(input: string): string {
  return String(input || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, ' | ')
    .replace(/\t/g, '  ')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfText(text: string): string {
  return toAsciiWinAnsi(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toAsciiWinAnsi(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a clean, multi-page A4 PDF buffer from a TeamMember record using
 * standard PDF 1.4 Type1 Helvetica fonts (zero external dependencies).
 */
export function buildTeamMemberCvPdf(member: TeamMember): { buffer: Buffer; filename: string } {
  const safeName = (member.name || 'Team_Member')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const filename = `${safeName || 'Team_Member'}_CV.pdf`;

  const lines: PdfLine[] = [];
  const pushWrapped = (text: string, opts: { bold?: boolean; size?: number; maxChars?: number; spaceAfter?: number } = {}) => {
    const size = opts.size ?? 10;
    const maxChars = opts.maxChars ?? (size >= 14 ? 62 : size >= 11 ? 78 : 88);
    const wrapped = wrapText(text, maxChars);
    wrapped.forEach((line, idx) => {
      lines.push({
        text: line,
        bold: opts.bold,
        size,
        spaceAfter: idx === wrapped.length - 1 ? (opts.spaceAfter ?? 3) : 2,
      });
    });
  };

  // Header
  pushWrapped('GEOSPATIAL WORKS BANGLADESH — CURRICULUM VITAE', { bold: true, size: 9, spaceAfter: 6 });
  pushWrapped(member.name || 'Team Member', { bold: true, size: 18, spaceAfter: 3 });
  const roleLine = [member.role, member.credentials].filter(Boolean).join(' | ');
  if (roleLine) pushWrapped(roleLine, { bold: true, size: 11, spaceAfter: 3 });
  const contactLine = [member.category, member.email, member.phone].filter(Boolean).join(' | ');
  if (contactLine) pushWrapped(contactLine, { size: 9, spaceAfter: 10 });

  const cvText = (member.fullCvText || '').trim();
  const scv = (member.structuredCv || {}) as Record<string, any>;

  if (cvText) {
    const rawLines = cvText.split(/\r?\n/);
    for (const raw of rawLines) {
      const trimmed = raw.trim();
      if (!trimmed) {
        lines.push({ text: '', size: 6, spaceAfter: 4 });
        continue;
      }
      const letters = trimmed.replace(/[^a-zA-Z]/g, '');
      const isHeading =
        trimmed.length <= 65 &&
        ((letters.length >= 4 && letters === letters.toUpperCase() && !trimmed.includes(':')) ||
          /^(PROFESSIONAL SUMMARY|CURRICULUM VITAE|KEY QUALIFICATIONS|CORE COMPETENCIES|EDUCATION|ACADEMIC|WORK EXPERIENCE|PROFESSIONAL EXPERIENCE|EXPERIENCE|PROJECTS|MEMBERSHIPS|CERTIFICATIONS|SKILLS|SOFTWARE|LANGUAGES|REFERENCES)/i.test(
            trimmed,
          ));
      if (isHeading) {
        lines.push({ text: '', size: 4, spaceAfter: 4 });
        pushWrapped(trimmed, { bold: true, size: 11, spaceAfter: 4 });
      } else {
        pushWrapped(trimmed, { size: 10, spaceAfter: 3 });
      }
    }
  } else {
    if (scv.summary || member.bio) {
      pushWrapped('PROFESSIONAL SUMMARY', { bold: true, size: 11, spaceAfter: 4 });
      pushWrapped(scv.summary || member.bio || '', { size: 10, spaceAfter: 8 });
    }

    const eduList = Array.isArray(scv.education) ? scv.education : Array.isArray(scv.degrees) ? scv.degrees : [];
    if (eduList.length > 0) {
      pushWrapped('EDUCATION', { bold: true, size: 11, spaceAfter: 4 });
      for (const ed of eduList) {
        const line = [ed.degree, ed.institution, ed.year].filter(Boolean).join(' — ');
        if (line) pushWrapped(`* ${line}`, { size: 10, spaceAfter: 3 });
      }
      lines.push({ text: '', size: 4, spaceAfter: 4 });
    }

    const expList = Array.isArray(scv.experience) ? scv.experience : Array.isArray(scv.projects) ? scv.projects : [];
    if (expList.length > 0) {
      pushWrapped('EXPERIENCE & PROJECTS', { bold: true, size: 11, spaceAfter: 4 });
      for (const exp of expList) {
        const title = [exp.role || exp.title, exp.company || exp.client, exp.period].filter(Boolean).join(' | ');
        if (title) pushWrapped(`* ${title}`, { bold: true, size: 10, spaceAfter: 2 });
        if (exp.highlights || exp.details) pushWrapped(`  ${exp.highlights || exp.details}`, { size: 9, spaceAfter: 4 });
      }
      lines.push({ text: '', size: 4, spaceAfter: 4 });
    }

    const regList = Array.isArray(scv.registrations) ? scv.registrations : Array.isArray(scv.licensures) ? scv.licensures : [];
    if (regList.length > 0) {
      pushWrapped('REGISTRATIONS & LICENSES', { bold: true, size: 11, spaceAfter: 4 });
      for (const reg of regList) pushWrapped(`* ${reg}`, { size: 10, spaceAfter: 2 });
      lines.push({ text: '', size: 4, spaceAfter: 4 });
    }

    const swList = Array.isArray(scv.software) ? scv.software : Array.isArray(scv.skills) ? scv.skills : [];
    if (swList.length > 0) {
      pushWrapped('SOFTWARE & TECHNICAL SKILLS', { bold: true, size: 11, spaceAfter: 4 });
      pushWrapped(swList.join(', '), { size: 10, spaceAfter: 6 });
    }
  }

  // Paginate into A4 pages (595 x 842 pt)
  const pageHeight = 842;
  const pageWidth = 595;
  const marginX = 50;
  const topY = 792;
  const bottomY = 52;

  const pages: string[][] = [[]];
  let cursorY = topY;

  for (const item of lines) {
    const fontSize = item.size ?? 10;
    const lineHeight = fontSize + 3.5;
    if (cursorY - lineHeight < bottomY) {
      pages.push([]);
      cursorY = topY;
    }
    if (item.text) {
      const font = item.bold ? 'F2' : 'F1';
      pages[pages.length - 1].push(
        `BT /${font} ${fontSize} Tf ${marginX} ${cursorY.toFixed(1)} Td (${escapePdfText(item.text)}) Tj ET`,
      );
    }
    cursorY -= lineHeight + (item.spaceAfter ?? 2);
  }

  // Build PDF objects:
  // 1: Catalog, 2: Pages, 3: Helvetica (F1), 4: Helvetica-Bold (F2), then per-page [Page, Content]
  const objects: string[] = [];
  objects.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
  const pageObjIds: number[] = [];
  const startObjId = 5;
  pages.forEach((_, idx) => pageObjIds.push(startObjId + idx * 2));
  objects.push(`2 0 obj << /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >> endobj`);
  objects.push('3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj');
  objects.push('4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj');

  pages.forEach((cmds, idx) => {
    const pageId = startObjId + idx * 2;
    const contentId = pageId + 1;
    const stream = cmds.join('\n');
    const streamLen = Buffer.byteLength(stream, 'utf8');
    objects.push(
      `${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >> endobj`,
    );
    objects.push(`${contentId} 0 obj << /Length ${streamLen} >> stream\n${stream}\nendstream endobj`);
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj + '\n';
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return { buffer: Buffer.from(pdf, 'utf8'), filename };
}
