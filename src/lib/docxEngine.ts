import JSZip from 'jszip';
import {
  DOMParser,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement,
} from '@xmldom/xmldom';
import type {
  BlankOccurrence,
  DetectedBlank,
  FieldInputType,
  TemplateField,
} from './types';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

// Matches 3..120 underscores (optionally with an immediate trailing hyphen typo like _____________-).
// Standalone lines of 35+ underscores alone in a paragraph are horizontal rule dividers, NOT fillable blanks.
const UNDERSCORE_RE = /_{3,120}-?/g;
// Matches ellipsis/dotted fill blanks like ………………………………………………. or ......
const DOTTED_RE = /(?:…{4,}|\.{6,})/g;
// Matches bracketed placeholders: [*], [•], [-], [--], [---], [____], [insert ...], [Financing Facility], etc.
const BRACKET_RE =
  /\[(?:\*|•|-{1,5}|_{3,120}|\?|(?:insert|please\s+insert|please\s+incorporate|name\s+of|date\s+of|specify|financing\s+facility)[^\]]{0,75})\]/gi;
// Matches inline hyphen blanks like --------------------------- (Directors), ignoring full-width dividers
const HYPHEN_RE = /-{6,}/g;

const PART_PRIORITY = (p: string): number => {
  if (p === 'word/document.xml') return 0;
  if (p.startsWith('word/header')) return 1;
  if (p.startsWith('word/footer')) return 2;
  return 3;
};

function isWordXmlPart(path: string): boolean {
  return (
    path === 'word/document.xml' ||
    /^word\/header\d*\.xml$/.test(path) ||
    /^word\/footer\d*\.xml$/.test(path)
  );
}

function getParagraphTextNodes(p: XmlElement): XmlElement[] {
  const nodes: XmlElement[] = [];
  const runs = p.getElementsByTagNameNS(W_NS, 'r');
  for (let i = 0; i < runs.length; i++) {
    const r = runs.item(i);
    if (!r) continue;
    const childNodes = r.childNodes;
    for (let j = 0; j < childNodes.length; j++) {
      const child = childNodes.item(j) as XmlElement | null;
      if (
        child &&
        child.nodeType === 1 &&
        child.namespaceURI === W_NS &&
        child.localName === 't'
      ) {
        nodes.push(child);
      }
    }
  }
  return nodes;
}

export function getParagraphFullText(p: XmlElement): string {
  return getParagraphTextNodes(p)
    .map((n) => n.textContent ?? '')
    .join('');
}

function setPreserveSpace(tNode: XmlElement): void {
  tNode.setAttributeNS(XML_NS, 'xml:space', 'preserve');
}

function toCamelKey(label: string): string {
  const cleaned = label
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return 'field';
  return cleaned
    .map((word, idx) =>
      idx === 0
        ? word.toLowerCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    )
    .join('');
}

function inferFieldType(label: string): FieldInputType {
  const lower = label.toLowerCase();
  if (lower.includes('email') || lower.includes('e-mail')) return 'email';
  if (lower.includes('phone') || lower.includes('mobile') || lower.includes('contact')) {
    return 'tel';
  }
  return 'text';
}

function inferLabelFromBracket(rawMatch: string, fullText: string, matchStart: number): {
  label: string;
  needsLeadingSpace: boolean;
} {
  const inner = rawMatch.slice(1, -1).trim();
  if (
    inner.length > 2 &&
    !/^[\*\•\-_\?]+$/.test(inner)
  ) {
    const cleaned = inner
      .replace(/^(?:please\s+)?(?:insert|incorporate|specify)\s+(?:the\s+)?/i, '')
      .replace(/\s+to\s+be\s+inserted$/i, '')
      .trim();
    if (cleaned.length >= 2) {
      return {
        label: cleaned.charAt(0).toUpperCase() + cleaned.slice(1),
        needsLeadingSpace: false,
      };
    }
  }
  return inferLabelFromContext(fullText, matchStart, rawMatch);
}

function inferLabelFromContext(fullText: string, matchStart: number, rawMatch: string): {
  label: string;
  needsLeadingSpace: boolean;
} {
  const before = fullText.slice(0, matchStart);
  const trimmedBefore = before.replace(/\s+$/, '');
  const needsLeadingSpace =
    before.length > 0 &&
    !/[\s(\["'/-]$/.test(before) &&
    !/^[:：]$/.test(trimmedBefore.slice(-1));

  const clauseMatch = trimmedBefore.match(
    /(?:^|[.,;(\n])\s*([^.,;(\n]{2,55}?)\s*[:-]?\s*$/
  );
  let candidate = (clauseMatch ? clauseMatch[1] : trimmedBefore).trim();
  candidate = candidate.replace(/^(to|of|vide|our|the|and|for)\s+/i, '').trim();

  const lower = candidate.toLowerCase();
  if (/m\/s\.?$/.test(lower)) {
    return { label: 'Borrower / Firm Name (M/s)', needsLeadingSpace: !before.endsWith(' ') };
  }
  if (/rs\.?$/.test(lower)) {
    return { label: 'Amount (Rs.)', needsLeadingSpace: !before.endsWith(' ') };
  }
  if (/rupees$/.test(lower)) {
    return { label: 'Amount in Words (Rupees)', needsLeadingSpace: !before.endsWith(' ') };
  }
  if (/sl\s*ref\s*no/.test(lower) || /ref\.?\s*no/.test(lower)) {
    return { label: 'Reference No.', needsLeadingSpace };
  }
  if (/sanction\s*letter\s*no/.test(lower)) {
    return { label: 'Sanction Letter No.', needsLeadingSpace };
  }
  if (/e-?mail/.test(lower)) {
    return { label: 'Email ID', needsLeadingSpace };
  }
  if (/phone|mobile/.test(lower)) {
    return { label: 'Phone No.', needsLeadingSpace };
  }
  if (/designation/.test(lower)) {
    return { label: 'Designation', needsLeadingSpace };
  }
  if (/kind\s*attn/.test(lower) || /mr\/ms/.test(lower)) {
    return { label: 'Kind Attention (Mr/Ms)', needsLeadingSpace };
  }
  if (/add$/.test(lower) || /address/.test(lower)) {
    return { label: 'Address', needsLeadingSpace };
  }
  if (/place$/.test(lower)) {
    return { label: 'Place', needsLeadingSpace };
  }
  if (/dated?$/.test(lower)) {
    return { label: 'Date', needsLeadingSpace };
  }
  if (candidate.length >= 2 && candidate.length <= 48) {
    const clean = candidate.replace(/[:\-–—]+$/, '').trim();
    return {
      label: clean.charAt(0).toUpperCase() + clean.slice(1),
      needsLeadingSpace,
    };
  }

  return {
    label: rawMatch.includes('…') ? 'Additional Specification' : 'Blank Field',
    needsLeadingSpace,
  };
}

/**
 * Scans a .docx buffer across document.xml, header*.xml, and footer*.xml
 * for fillable blanks: underscores, bracketed markers ([*], [•], [-], [---], [insert ...]),
 * hyphen runs, dotted placeholders, trailing-colon blanks, and empty table value cells.
 */
export async function scanDocxBlanks(
  docxBuffer: ArrayBuffer | Uint8Array
): Promise<DetectedBlank[]> {
  const zip = await JSZip.loadAsync(docxBuffer);
  const parts = Object.keys(zip.files)
    .filter((p) => !zip.files[p].dir && isWordXmlPart(p))
    .sort((a, b) => PART_PRIORITY(a) - PART_PRIORITY(b) || a.localeCompare(b));

  const parser = new DOMParser();
  const detected: DetectedBlank[] = [];

  for (const partPath of parts) {
    const xmlStr = await zip.file(partPath)!.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = doc.getElementsByTagNameNS(W_NS, 'p');

    const emptyCellParagraphs = new Set<XmlElement>();

    // 1. Scan 2-column tables for empty right-hand value cells adjacent to a label cell
    const tables = doc.getElementsByTagNameNS(W_NS, 'tbl');
    for (let ti = 0; ti < tables.length; ti++) {
      const tbl = tables.item(ti);
      if (!tbl) continue;
      const rows = tbl.childNodes;
      for (let ri = 0; ri < rows.length; ri++) {
        const row = rows.item(ri) as XmlElement | null;
        if (!row || row.nodeType !== 1 || row.localName !== 'tr') continue;
        const cells: XmlElement[] = [];
        for (let ci = 0; ci < row.childNodes.length; ci++) {
          const c = row.childNodes.item(ci) as XmlElement | null;
          if (c && c.nodeType === 1 && c.localName === 'tc') cells.push(c);
        }
        if (cells.length >= 2) {
          const leftText = Array.from(cells[0].getElementsByTagNameNS(W_NS, 'p'))
            .map((p) => getParagraphFullText(p))
            .join(' ')
            .trim();
          const lastCell = cells[cells.length - 1];
          const rightParagraphs = lastCell.getElementsByTagNameNS(W_NS, 'p');
          const rightText = Array.from(rightParagraphs)
            .map((p) => getParagraphFullText(p))
            .join('')
            .trim();
          if (
            cells.length === 2 &&
            leftText.length >= 2 &&
            leftText.length <= 45 &&
            !/^sr\.?\s*no\.?$/i.test(leftText) &&
            rightText === '' &&
            rightParagraphs.length === 1
          ) {
            const targetP = rightParagraphs.item(0);
            if (!targetP) continue;
            emptyCellParagraphs.add(targetP);
            let pIdx = -1;
            for (let k = 0; k < paragraphs.length; k++) {
              if (paragraphs.item(k) === targetP) {
                pIdx = k;
                break;
              }
            }
            if (pIdx >= 0) {
              const cleanLabel = leftText.replace(/[:\-]+$/, '').trim();
              detected.push({
                id: `${partPath}#p${pIdx}#cell`,
                partPath,
                paragraphIndex: pIdx,
                kind: 'empty_cell',
                matchIndexInParagraph: 0,
                rawMatch: '',
                suggestedLabel: cleanLabel,
                suggestedKey: toCamelKey(cleanLabel),
                suggestedType: inferFieldType(cleanLabel),
                needsLeadingSpace: false,
                contextSnippet: `${cleanLabel}: [Table cell]`,
              });
            }
          }
        }
      }
    }

    // 2. Scan each paragraph for brackets, underscores, hyphens, dotted runs, and trailing colons
    for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
      const p = paragraphs.item(pIdx);
      if (!p || emptyCellParagraphs.has(p)) continue;

      const fullText = getParagraphFullText(p);
      const trimmed = fullText.trim();
      if (!trimmed) continue;

      // Ignore pure full-width divider lines (>= 35 underscores or hyphens alone)
      if (/^(?:_{35,}|-{35,})$/.test(trimmed)) continue;

      // A) Bracketed placeholders ([*], [•], [-], [--], [---], [____], [insert ...])
      BRACKET_RE.lastIndex = 0;
      const bMatches: Array<{ index: number; text: string }> = [];
      let m: RegExpExecArray | null;
      while ((m = BRACKET_RE.exec(fullText)) !== null) {
        bMatches.push({ index: m.index, text: m[0] });
      }
      bMatches.forEach((bm, mIdx) => {
        const { label, needsLeadingSpace } = inferLabelFromBracket(
          bm.text,
          fullText,
          bm.index
        );
        const startCtx = Math.max(0, bm.index - 24);
        const endCtx = Math.min(fullText.length, bm.index + bm.text.length + 24);
        detected.push({
          id: `${partPath}#p${pIdx}#b${mIdx}`,
          partPath,
          paragraphIndex: pIdx,
          kind: 'bracket',
          matchIndexInParagraph: mIdx,
          rawMatch: bm.text,
          suggestedLabel: label,
          suggestedKey: toCamelKey(label),
          suggestedType: inferFieldType(label),
          needsLeadingSpace,
          contextSnippet: fullText.slice(startCtx, endCtx).trim(),
        });
      });

      // B) Underscore runs (skipping underscores already inside a bracketed match)
      UNDERSCORE_RE.lastIndex = 0;
      const uMatches: Array<{ index: number; text: string }> = [];
      while ((m = UNDERSCORE_RE.exec(fullText)) !== null) {
        const insideBracket = bMatches.some(
          (bm) => m!.index >= bm.index && m!.index < bm.index + bm.text.length
        );
        if (!insideBracket) {
          uMatches.push({ index: m.index, text: m[0] });
        }
      }
      uMatches.forEach((um, mIdx) => {
        const { label, needsLeadingSpace } = inferLabelFromContext(
          fullText,
          um.index,
          um.text
        );
        const afterChar = fullText[um.index + um.text.length] || '';
        const needsTrailingSpace = Boolean(afterChar && /[A-Za-z0-9]/.test(afterChar));
        const startCtx = Math.max(0, um.index - 28);
        const endCtx = Math.min(fullText.length, um.index + um.text.length + 24);
        detected.push({
          id: `${partPath}#p${pIdx}#u${mIdx}`,
          partPath,
          paragraphIndex: pIdx,
          kind: 'underscore',
          matchIndexInParagraph: mIdx,
          rawMatch: um.text,
          suggestedLabel: label,
          suggestedKey: toCamelKey(label),
          suggestedType: inferFieldType(label),
          needsLeadingSpace,
          needsTrailingSpace,
          contextSnippet: fullText.slice(startCtx, endCtx).trim(),
        });
      });

      // C) Standalone hyphen runs >= 6 chars outside brackets
      HYPHEN_RE.lastIndex = 0;
      const hMatches: Array<{ index: number; text: string }> = [];
      while ((m = HYPHEN_RE.exec(fullText)) !== null) {
        const insideBracket = bMatches.some(
          (bm) => m!.index >= bm.index && m!.index < bm.index + bm.text.length
        );
        if (!insideBracket) {
          hMatches.push({ index: m.index, text: m[0] });
        }
      }
      hMatches.forEach((hm, mIdx) => {
        const { label, needsLeadingSpace } = inferLabelFromContext(
          fullText,
          hm.index,
          hm.text
        );
        const startCtx = Math.max(0, hm.index - 24);
        const endCtx = Math.min(fullText.length, hm.index + hm.text.length + 24);
        detected.push({
          id: `${partPath}#p${pIdx}#h${mIdx}`,
          partPath,
          paragraphIndex: pIdx,
          kind: 'hyphen_run',
          matchIndexInParagraph: mIdx,
          rawMatch: hm.text,
          suggestedLabel: label,
          suggestedKey: toCamelKey(label),
          suggestedType: inferFieldType(label),
          needsLeadingSpace,
          contextSnippet: fullText.slice(startCtx, endCtx).trim(),
        });
      });

      // D) Dotted blanks
      DOTTED_RE.lastIndex = 0;
      const dMatches: Array<{ index: number; text: string }> = [];
      while ((m = DOTTED_RE.exec(fullText)) !== null) {
        dMatches.push({ index: m.index, text: m[0] });
      }
      dMatches.forEach((dm, mIdx) => {
        const { label, needsLeadingSpace } = inferLabelFromContext(
          fullText,
          dm.index,
          dm.text
        );
        const startCtx = Math.max(0, dm.index - 28);
        const endCtx = Math.min(fullText.length, dm.index + dm.text.length + 24);
        detected.push({
          id: `${partPath}#p${pIdx}#d${mIdx}`,
          partPath,
          paragraphIndex: pIdx,
          kind: 'dotted',
          matchIndexInParagraph: mIdx,
          rawMatch: dm.text,
          suggestedLabel: label,
          suggestedKey: toCamelKey(label),
          suggestedType: inferFieldType(label),
          needsLeadingSpace,
          contextSnippet: fullText.slice(startCtx, endCtx).trim(),
        });
      });

      // E) Standalone short label ending with ':' or 'Ref.No.' or 'For M/S'
      if (
        bMatches.length === 0 &&
        uMatches.length === 0 &&
        hMatches.length === 0 &&
        dMatches.length === 0 &&
        trimmed.length <= 32 &&
        /^(?:Date|Ref\.?\s*No\.?|Place|Name|Designation|Phone(?:\s*No)?|Email(?:\s*Id)?|Emp\.?\s*Name|Emp\.?\s*Code|Emp\.?\s*Designation|Constitution\s*Type|For\s+M\/S)\s*[:.]?\s*$/i.test(
          trimmed
        )
      ) {
        const cleanLabel = trimmed.replace(/[:.]+$/, '').trim();
        detected.push({
          id: `${partPath}#p${pIdx}#prefix`,
          partPath,
          paragraphIndex: pIdx,
          kind: 'after_prefix',
          matchIndexInParagraph: 0,
          rawMatch: fullText,
          suggestedLabel: cleanLabel,
          suggestedKey: toCamelKey(cleanLabel),
          suggestedType: inferFieldType(cleanLabel),
          needsLeadingSpace: !fullText.endsWith(' '),
          contextSnippet: trimmed,
        });
      }
    }
  }

  return detected;
}

/**
 * Groups raw detected blanks with identical suggested keys into unified TemplateFields.
 */
export function buildAutoFieldsFromBlanks(blanks: DetectedBlank[]): TemplateField[] {
  const byKey = new Map<string, TemplateField>();

  for (const b of blanks) {
    let key = b.suggestedKey || 'field';
    if (key === 'blankField' || key === 'additionalSpecification') {
      key = `${key}_${byKey.size + 1}`;
    }

    const occ: BlankOccurrence = {
      id: b.id,
      partPath: b.partPath,
      paragraphIndex: b.paragraphIndex,
      kind: b.kind,
      matchIndexInParagraph: b.matchIndexInParagraph,
      rawMatch: b.rawMatch,
      needsLeadingSpace: b.needsLeadingSpace,
      needsTrailingSpace: b.needsTrailingSpace,
      contextSnippet: b.contextSnippet,
    };

    const existing = byKey.get(key);
    if (existing) {
      existing.occurrences.push(occ);
      existing.hint = `Fills ${existing.occurrences.length} occurrences across document`;
    } else {
      byKey.set(key, {
        key,
        label: b.suggestedLabel,
        placeholder: `Enter ${b.suggestedLabel.toLowerCase()}`,
        inputType: b.suggestedType,
        required: !b.contextSnippet.includes('☐') && b.suggestedLabel !== 'Blank Field',
        occurrences: [occ],
        hint: b.contextSnippet,
      });
    }
  }

  return Array.from(byKey.values());
}

interface ParagraphReplacement {
  occurrence: BlankOccurrence;
  value: string;
}

function replaceRangeAcrossTextNodes(
  p: XmlElement,
  matchStart: number,
  matchEnd: number,
  replacement: string
): void {
  const textNodes = getParagraphTextNodes(p);
  const segments: Array<{ node: XmlElement; text: string; start: number; end: number }> = [];
  let cursor = 0;
  for (const node of textNodes) {
    const text = node.textContent ?? '';
    segments.push({ node, text, start: cursor, end: cursor + text.length });
    cursor += text.length;
  }

  let firstHandled = false;
  for (const seg of segments) {
    if (seg.end <= matchStart || seg.start >= matchEnd) continue;

    if (!firstHandled) {
      firstHandled = true;
      const before = seg.text.slice(0, Math.max(0, matchStart - seg.start));
      const after = matchEnd <= seg.end ? seg.text.slice(matchEnd - seg.start) : '';
      seg.node.textContent = before + replacement + after;
      setPreserveSpace(seg.node);
    } else {
      const after = matchEnd < seg.end ? seg.text.slice(matchEnd - seg.start) : '';
      seg.node.textContent = after;
      if (after.startsWith(' ') || after.endsWith(' ')) {
        setPreserveSpace(seg.node);
      }
    }
  }
}

function findNthRegexMatch(
  fullText: string,
  regex: RegExp,
  targetIndex: number
): { start: number; end: number; text: string } | null {
  const re = new RegExp(
    regex.source,
    regex.flags.includes('g') ? regex.flags : regex.flags + 'g'
  );
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = re.exec(fullText)) !== null) {
    if (idx === targetIndex) {
      return { start: m.index, end: m.index + m[0].length, text: m[0] };
    }
    idx++;
  }
  return null;
}

function findNthExactMatch(
  fullText: string,
  needle: string,
  targetIndex: number
): { start: number; end: number; text: string } | null {
  if (!needle) return null;
  let from = 0;
  let idx = 0;
  while (from <= fullText.length) {
    const pos = fullText.indexOf(needle, from);
    if (pos === -1) return null;
    if (idx === targetIndex) {
      return { start: pos, end: pos + needle.length, text: needle };
    }
    idx++;
    from = pos + needle.length;
  }
  return null;
}

function appendTextToParagraph(
  doc: XmlDocument,
  p: XmlElement,
  value: string,
  needsSpace: boolean
): void {
  const textNodes = getParagraphTextNodes(p);
  const prefix = needsSpace ? ' ' : '';

  if (textNodes.length > 0) {
    const lastT = textNodes[textNodes.length - 1];
    const current = lastT.textContent ?? '';
    const extraSpace = needsSpace && !current.endsWith(' ') ? ' ' : '';
    lastT.textContent = current + extraSpace + value;
    setPreserveSpace(lastT);
    return;
  }

  const run = doc.createElementNS(W_NS, 'w:r');
  const pPrList = p.getElementsByTagNameNS(W_NS, 'pPr');
  if (pPrList.length > 0) {
    const pPr = pPrList.item(0)!;
    const pRPrList = pPr.getElementsByTagNameNS(W_NS, 'rPr');
    if (pRPrList.length > 0) {
      const clonedRPr = pRPrList.item(0)!.cloneNode(true);
      run.appendChild(clonedRPr);
    }
  }
  const t = doc.createElementNS(W_NS, 'w:t');
  setPreserveSpace(t);
  t.textContent = prefix + value;
  run.appendChild(t);
  p.appendChild(run);
}

/**
 * Applies user form values directly to the original .docx ZIP archive's XML parts
 * while preserving 100% of formatting, logos, headers, footers, alignments, and tables.
 */
export async function fillDocxTemplate(
  docxBuffer: ArrayBuffer | Uint8Array,
  fields: TemplateField[],
  values: Record<string, string>
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(docxBuffer);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  const byPart = new Map<string, Map<number, ParagraphReplacement[]>>();

  for (const field of fields) {
    const rawVal = values[field.key];
    if (typeof rawVal !== 'string' || rawVal.trim() === '') continue;
    const cleanVal = rawVal.trim();

    for (const occ of field.occurrences) {
      let partMap = byPart.get(occ.partPath);
      if (!partMap) {
        partMap = new Map();
        byPart.set(occ.partPath, partMap);
      }
      let list = partMap.get(occ.paragraphIndex);
      if (!list) {
        list = [];
        partMap.set(occ.paragraphIndex, list);
      }
      list.push({ occurrence: occ, value: cleanVal });
    }
  }

  for (const [partPath, pMap] of byPart.entries()) {
    const file = zip.file(partPath);
    if (!file) continue;

    const xmlStr = await file.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = doc.getElementsByTagNameNS(W_NS, 'p');

    for (const [pIdx, replacements] of pMap.entries()) {
      const p = paragraphs.item(pIdx);
      if (!p) continue;

      const fullText = getParagraphFullText(p);

      const ranged: Array<{ start: number; end: number; replacement: string }> = [];
      const appends: Array<{ value: string; needsSpace: boolean }> = [];

      for (const item of replacements) {
        const { occurrence, value } = item;
        const formattedValue = `${occurrence.valuePrefix ?? ''}${value}${occurrence.valueSuffix ?? ''}`;

        if (occurrence.kind === 'after_prefix' || occurrence.kind === 'empty_cell') {
          appends.push({
            value: formattedValue,
            needsSpace: Boolean(occurrence.needsLeadingSpace),
          });
          continue;
        }

        let found: { start: number; end: number; text: string } | null = null;
        if (occurrence.kind === 'exact_text') {
          found = findNthExactMatch(
            fullText,
            occurrence.rawMatch,
            occurrence.matchIndexInParagraph
          );
        } else {
          const regex =
            occurrence.kind === 'dotted'
              ? DOTTED_RE
              : occurrence.kind === 'bracket'
                ? BRACKET_RE
                : occurrence.kind === 'hyphen_run'
                  ? HYPHEN_RE
                  : UNDERSCORE_RE;
          found = findNthRegexMatch(fullText, regex, occurrence.matchIndexInParagraph);
        }

        if (found) {
          const leading =
            occurrence.needsLeadingSpace &&
            found.start > 0 &&
            !/[\s(\["'/-]/.test(fullText[found.start - 1])
              ? ' '
              : '';
          const trailing =
            occurrence.needsTrailingSpace &&
            found.end < fullText.length &&
            !/[\s.,;)\]"'/-]/.test(fullText[found.end])
              ? ' '
              : '';
          ranged.push({
            start: found.start,
            end: found.end,
            replacement: leading + formattedValue + trailing,
          });
        }
      }

      // Apply ranged replacements in reverse order so character offsets remain exact
      ranged.sort((a, b) => b.start - a.start);
      for (const r of ranged) {
        replaceRangeAcrossTextNodes(p, r.start, r.end, r.replacement);
      }

      for (const app of appends) {
        appendTextToParagraph(doc, p, app.value, app.needsSpace);
      }
    }

    const updatedXml = serializer.serializeToString(doc);
    zip.file(partPath, updatedXml);
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
