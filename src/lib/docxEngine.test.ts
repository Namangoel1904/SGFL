import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';
import {
  buildAutoFieldsFromBlanks,
  fillDocxTemplate,
  getParagraphFullText,
  scanDocxBlanks,
} from './docxEngine';
import {
  CARD_01_FIELDS,
  CARD_02_FIELDS,
  CARD_03_FIELDS,
  CARD_04_FIELDS,
  CARD_05_FIELDS,
  CARD_06_FIELDS,
  CARD_07_FIELDS,
  CARD_08_FIELDS,
  CARD_09_FIELDS,
  CARD_10_FIELDS,
  CARD_11_FIELDS,
  CARD_12_FIELDS,
  INITIAL_TEMPLATE_CARDS,
} from './templateSchemas';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

async function readPartTexts(docxBytes: Uint8Array, partPath: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(docxBytes);
  const xml = await zip.file(partPath)!.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const ps = doc.getElementsByTagNameNS(W_NS, 'p');
  const out: string[] = [];
  for (let i = 0; i < ps.length; i++) {
    out.push(getParagraphFullText(ps.item(i)!));
  }
  return out;
}

test('All 12 INITIAL_TEMPLATE_CARDS are ready and backed by valid .docx files in public/templates', async () => {
  assert.equal(INITIAL_TEMPLATE_CARDS.length, 12);
  for (const card of INITIAL_TEMPLATE_CARDS) {
    assert.equal(card.status, 'ready', `${card.id} should be ready`);
    assert.ok(card.fields.length >= 8, `${card.id} should have mapped fields`);
    const filePath = path.resolve('public/templates', card.fileName || `${card.id}.docx`);
    const buf = await fs.readFile(filePath);
    assert.equal(buf[0], 0x50);
    assert.equal(buf[1], 0x4b);
  }
});

test('Card 01 fills all mapped blanks across document.xml and footer2.xml while preserving logo and divider line', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-01.docx'));

  const filled = await fillDocxTemplate(raw, CARD_01_FIELDS, {
    borrowerName: 'Apex Auto & Traders Pvt. Ltd.',
    borrowerAddress: 'Plot 42, Okhla Industrial Estate Phase III, New Delhi',
    attentionName: 'Rajesh Sharma',
    letterDate: '18/12/2026',
    refNo: 'SGFL/DF/2026/409',
    earlierSanctionNo: 'SGFL/DF/2025/112',
    earlierSanctionDate: '12/01/2026',
    sgflName: 'Vikram Mehta',
    sgflDesignation: 'Vice President',
    sgflPhone: '9811044210',
    sgflEmail: 'vikram@sgfinserve.com',
    place: 'New Delhi',
    borrowerDate: '19/12/2026',
  });

  const docParagraphs = await readPartTexts(filled, 'word/document.xml');
  assert.equal(docParagraphs[0], 'Date: 18/12/2026');
  assert.equal(docParagraphs[2], 'Ref.No. SGFL/DF/2026/409');
  assert.equal(docParagraphs[4], 'M/s Apex Auto & Traders Pvt. Ltd.');
  assert.equal(docParagraphs[5], 'Add: Plot 42, Okhla Industrial Estate Phase III, New Delhi');
  assert.equal(docParagraphs[7], 'Kind attn. Mr/Ms Rajesh Sharma');
  assert.ok(docParagraphs[10].includes('earlier sanction Letter no- SGFL/DF/2025/112 dated 12/01/2026'));
  assert.ok(docParagraphs[10].includes('to M/s Apex Auto & Traders Pvt. Ltd.'));
  assert.equal(docParagraphs[20], 'Name: Vikram Mehta');
  assert.equal(docParagraphs[34], 'Place: New Delhi');
  assert.equal(docParagraphs[35], 'Date: 19/12/2026');

  // Verify the 81-char horizontal divider in Annex A is preserved untouched
  assert.equal(
    docParagraphs[79],
    '_________________________________________________________________________________'
  );

  const footerParagraphs = await readPartTexts(filled, 'word/footer2.xml');
  assert.equal(footerParagraphs[7], 'SL Ref no: SGFL/DF/2026/409');
  assert.equal(footerParagraphs[8], 'M/s Apex Auto & Traders Pvt. Ltd.');

  const zip = await JSZip.loadAsync(filled);
  assert.ok(zip.file('word/media/image1.png') !== null);
  assert.ok(zip.file('word/header2.xml') !== null);
});

test('Card 02 fills disbursement amount, words, Date, and bank details table cells', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-02.docx'));

  const filled = await fillDocxTemplate(raw, CARD_02_FIELDS, {
    requestDate: '18/12/2026',
    amountNumeric: '25,00,000/-',
    amountWords: 'Twenty-Five Lakh',
    bankName: 'HDFC Bank Ltd.',
    accountNumber: '50200048192034',
    ifscCode: 'HDFC0000492',
    branch: 'Connaught Place',
  });

  const docParagraphs = await readPartTexts(filled, 'word/document.xml');
  assert.equal(docParagraphs[0], 'Date: 18/12/2026');
  assert.ok(docParagraphs[9].includes('Rs. 25,00,000/- (Rupees Twenty-Five Lakh only)'));
  assert.equal(docParagraphs[12], 'HDFC Bank Ltd.');
  assert.equal(docParagraphs[14], '50200048192034');
  assert.equal(docParagraphs[16], 'HDFC0000492');
  assert.equal(docParagraphs[18], 'Connaught Place');
  assert.equal(docParagraphs[46], '_______________________');
});

test('Card 03 (NTB Credit Limits) fills document and footer2 with proper spacing and exact_text refNo', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-03.docx'));
  const filled = await fillDocxTemplate(raw, CARD_03_FIELDS, {
    borrowerName: 'Apex Mobility Pvt. Ltd.',
    borrowerAddress: 'Sector 18, Gurugram',
    attentionName: 'Neha Verma',
    letterDate: '18/12/2026',
    refNo: 'SGFL/NTB/2026/888',
    sgflName: 'Vikram Mehta',
    sgflDesignation: 'VP Credit',
    sgflPhone: '9811044210',
    sgflEmail: 'vikram@sgfinserve.com',
    place: 'Gurugram',
  });

  const docParagraphs = await readPartTexts(filled, 'word/document.xml');
  assert.equal(docParagraphs[0], 'Date: 18/12/2026');
  assert.equal(docParagraphs[2], 'Ref.No. SGFL/NTB/2026/888');
  assert.equal(docParagraphs[4], 'M/s Apex Mobility Pvt. Ltd.');
  assert.equal(docParagraphs[5], 'Add: Sector 18, Gurugram');
  assert.equal(docParagraphs[7], 'Kind attn. Mr/Ms Neha Verma');
  assert.ok(docParagraphs[10].includes('inform M/S Apex Mobility Pvt. Ltd.'));
  assert.equal(docParagraphs[17], 'Name: Vikram Mehta');
  assert.equal(docParagraphs[32], 'Place: Gurugram');

  const footerParagraphs = await readPartTexts(filled, 'word/footer2.xml');
  assert.equal(footerParagraphs[6], 'SL Ref no: SGFL/NTB/2026/888');
  assert.ok(footerParagraphs[7].includes('M/s Apex Mobility Pvt. Ltd. Page'));
});

test('Card 04 (Board Resolution) replaces sample entity, hyphen run directors, and Annexure table cells', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-04.docx'));
  const filled = await fillDocxTemplate(raw, CARD_04_FIELDS, {
    companyName: 'APEX AUTO INDIA PRIVATE LIMITED',
    meetingDate: '18/12/2026',
    meetingAddress: 'PLOT 12, CONNAUGHT PLACE, NEW DELHI - 110001',
    amountNumeric: '3,00,00,000',
    amountWords: 'Rupees Three Crore Only',
    authorizedDirectors: 'Mr. Rajesh Sharma and Mr. Amit Kapoor',
    guarantorName: 'Mr. Rajesh Sharma',
    companyCin: 'U74999DL2020PTC123456',
    companyPhone: '9811044210',
    companyEmail: 'accounts@apexauto.in',
    sig1Name: 'Rajesh Sharma',
    sig1Designation: 'Managing Director',
    sig1Din: '08192837',
  });

  const p = await readPartTexts(filled, 'word/document.xml');
  assert.ok(p[0].includes('APEX AUTO INDIA PRIVATE LIMITED'));
  assert.ok(p[0].includes('18/12/2026'));
  assert.ok(p[0].includes('PLOT 12, CONNAUGHT PLACE, NEW DELHI - 110001'));
  assert.ok(p[2].includes('3,00,00,000'));
  assert.ok(p[7].includes('Mr. Rajesh Sharma and Mr. Amit Kapoor (Directors)'));
  assert.ok(p[11].includes('Mr. Rajesh Sharma be and hereby requested'));
  assert.equal(p[22], 'For M/S APEX AUTO INDIA PRIVATE LIMITED');
  assert.equal(p[44], 'U74999DL2020PTC123456');
  assert.equal(p[37], 'Rajesh Sharma');
});

test('Card 05 (Partnership Authority Letter) replaces sample Frontier Motocorp details cleanly', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-05.docx'));
  const filled = await fillDocxTemplate(raw, CARD_05_FIELDS, {
    firmName: 'M/S ZENITH MOTORS',
    deedDate: '01-04-2022',
    sanctionRefNo: 'SGFL/TS/26-27/2200/01082026',
    sanctionDate: '15-08-2026',
    facilityAmountFull: 'Rs. 2,50,00,000/- (Indian Rupees Two Crore Fifty Lakhs Only)',
    place: 'Pune',
    partner1Name: 'Mr. Rohan Kulkarni',
    partner2Name: 'Mrs. Priya Kulkarni',
    partner3Name: 'Mr. Sanjay Joshi',
    firmPhone: '9822011223',
    firmEmail: 'rohan@zenithmotors.in',
  });

  const p = await readPartTexts(filled, 'word/document.xml');
  assert.ok(p[11].includes('M/S ZENITH MOTORS'));
  assert.ok(p[11].includes('01-04-2022'));
  assert.ok(p[12].includes('SGFL/TS/26-27/2200/01082026'));
  assert.ok(p[43].includes('Pune'));
  assert.ok(p[65].includes('Rs. 2,50,00,000/-'));
  assert.equal(p[76], 'M/S ZENITH MOTORS');
});

test('Card 06 (Sole Proprietorship Declaration) fills narrative blanks and table cells', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-06.docx'));
  const filled = await fillDocxTemplate(raw, CARD_06_FIELDS, {
    proprietorName: 'Suresh Agarwal',
    proprietorAddress: '14 Civil Lines, Jaipur',
    firmName: 'Agarwal Automobiles',
    sanctionRefNo: 'SGFL/SP/2026/09',
    sanctionDate: '18/12/2026',
    place: 'Jaipur',
    proprietorPhone: '9829012345',
    proprietorEmail: 'suresh@agarwalauto.in',
    guarantorName: 'Meena Agarwal',
  });

  const p = await readPartTexts(filled, 'word/document.xml');
  assert.ok(p[6].includes('Suresh Agarwal'));
  assert.ok(p[6].includes('14 Civil Lines, Jaipur'));
  assert.ok(p[7].includes('Agarwal Automobiles'));
  assert.ok(p[8].includes('SGFL/SP/2026/09'));
  assert.equal(p[36], 'Suresh Agarwal');
  assert.equal(p[49], 'Meena Agarwal');
});

test('Card 07 (Authorisation for Authorised Persons) replaces [•], [-], [insert ...] brackets and table cells', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-07.docx'));
  const filled = await fillDocxTemplate(raw, CARD_07_FIELDS, {
    letterDate: '18/12/2026',
    sgflAddress: '11th Floor, Tower B, Gurugram',
    attentionName: 'Vikram Mehta',
    financingFacility: 'Dealer Finance Facility',
    borrowerName: 'Apex Traders LLP',
    facilityAgreementDate: '18/12/2026',
    sanctionLetterDate: '10/12/2026',
    auth1Name: 'Karan Malhotra',
    auth1Email: 'karan@apextraders.in',
    auth1Mobile: '9811122233',
  });

  const p = await readPartTexts(filled, 'word/document.xml');
  assert.ok(p[5].includes('18/12/2026'));
  assert.ok(p[9].includes('11th Floor, Tower B, Gurugram'));
  assert.ok(p[10].includes('Vikram Mehta'));
  assert.ok(p[14].includes('Dealer Finance Facility'));
  assert.ok(p[14].includes('Apex Traders LLP'));
  assert.ok(p[16].includes('10/12/2026'));
  assert.equal(p[40], 'Karan Malhotra');
  assert.equal(p[41], 'karan@apextraders.in');
  assert.equal(p[43], '9811122233');
});

test('Card 08 (Master Facility Agreement) fills Key Facts Statement Rs. /- prefix/suffix, brackets, and Table 9', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-08.docx'));
  const filled = await fillDocxTemplate(raw, CARD_08_FIELDS, {
    borrowerName: 'Apex Manufacturing Pvt. Ltd.',
    borrowerRegdAddress: 'Plot 7, MIDC Pune',
    borrowerCin: 'U28900MH2019PTC321001',
    borrowerPan: 'AABCA1234D',
    sanctionRefNo: 'SGFL/MFA/2026/77',
    sanctionDate: '18/12/2026',
    sanctionedLoanAmount: '5,00,00,000',
    noticeAttention: 'Mr. Vivek Joshi',
    noticeEmail: 'vivek@apexmfg.in',
  });

  const p = await readPartTexts(filled, 'word/document.xml');
  assert.ok(p[1083].includes('Apex Manufacturing Pvt. Ltd.'));
  assert.ok(p[1085].includes('Plot 7, MIDC Pune'));
  assert.ok(p[1087].includes('U28900MH2019PTC321001'));
  assert.ok(p[1088].includes('AABCA1234D'));
  assert.ok(p[1232].includes('SGFL/MFA/2026/77'));
  assert.ok(p[1346].includes('Rs. 5,00,00,000/-'));
  assert.ok(p[1177].includes('Mr. Vivek Joshi'));
});

test('Card 09 (UBO Declaration) inserts trailing space on narrative blank and populates UBO table', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-09.docx'));
  const filled = await fillDocxTemplate(raw, CARD_09_FIELDS, {
    declarationDate: '18/12/2026',
    entityName: 'Apex Retail Pvt. Ltd.',
    uboSummaryNames: 'Rajesh Sharma (55%), Anita Sharma (45%)',
    ubo1Name: 'Rajesh Sharma',
    ubo1Id: 'ABCDE1234F',
    ubo1Share: '55%',
  });

  const p = await readPartTexts(filled, 'word/document.xml');
  assert.equal(p[1], 'Date: 18/12/2026');
  assert.equal(p[3], 'Subject: Declaration of Ultimate Beneficial Owners – Apex Retail Pvt. Ltd.');
  assert.ok(p[7].includes('of Apex Retail Pvt. Ltd. as follows:'));
  assert.equal(p[11], 'Rajesh Sharma');
  assert.equal(p[12], 'ABCDE1234F');
  assert.equal(p[13], '55%');
});

test('Card 10 & Card 11 fill 75/86-char address blanks, signature brackets, and IPV verification blocks', async () => {
  const raw10 = await fs.readFile(path.resolve('public/templates/card-10.docx'));
  const filled10 = await fillDocxTemplate(raw10, CARD_10_FIELDS, {
    applicantName: 'Ramesh Verma',
    residenceAddress: '45 Lotus Enclave, Sector 50, Noida',
    consentDate: '18/12/2026',
    taxCountry: 'India',
    citizenshipCountry: 'India',
    citizenshipCode: 'IN',
    signatureText: 'Ramesh Verma',
    ipvEmpName: 'Sandeep Nair',
    ipvEmpCode: 'EMP091',
  });
  const p10 = await readPartTexts(filled10, 'word/document.xml');
  assert.ok(p10[3].includes('Ramesh Verma'));
  assert.ok(p10[3].includes('45 Lotus Enclave, Sector 50, Noida'));
  assert.ok(p10[30].includes('Signature: Ramesh Verma'));
  assert.equal(p10[45], 'Emp Name: Sandeep Nair');

  const raw11 = await fs.readFile(path.resolve('public/templates/card-11.docx'));
  const filled11 = await fillDocxTemplate(raw11, CARD_11_FIELDS, {
    entityName: 'Apex Logistics Pvt. Ltd.',
    registeredAddress: 'Tower C, Cyber City, Gurugram',
    constitutionType: 'Private Limited Company',
    consentDate: '18/12/2026',
    signatureText: 'Authorized Signatory',
    ipvEmpName: 'Pooja Singh',
    ipvEmpCode: 'EMP102',
  });
  const p11 = await readPartTexts(filled11, 'word/document.xml');
  assert.ok(p11[3].includes('Apex Logistics Pvt. Ltd.'));
  assert.ok(p11[3].includes('Tower C, Cyber City, Gurugram'));
  assert.ok(p11[13].includes('Private Limited Company'));
  assert.ok(p11[37].includes('Pooja Singh'));
  assert.ok(p11[38].includes('EMP102'));
});

test('Card 12 (Dual Name / DOB / Signature Declaration) fills Schedule table and dual names', async () => {
  const raw = await fs.readFile(path.resolve('public/templates/card-12.docx'));
  const filled = await fillDocxTemplate(raw, CARD_12_FIELDS, {
    executionDate: '18/12/2026',
    executionPlace: 'Mumbai',
    deponentName: 'Aarav Patel',
    deponentAddress: '10 Marine Drive, Mumbai',
    deponentPanCin: 'AFZPK1234L',
    deponentCapacity: 'Director',
    borrowerName: 'Patel Enterprises Pvt. Ltd.',
    loanAccountNo: 'LN-2026-901',
    facilityType: 'Term Loan',
    sanctionedAmount: 'Rs. 1,00,00,000/-',
    dateOfSanction: '15/12/2026',
    dualNamePrimary: 'Aarav Patel',
    dualNameAlias: 'Aarav K. Patel',
  });

  const p = await readPartTexts(filled, 'word/document.xml');
  assert.equal(p[38], '18/12/2026');
  assert.equal(p[41], 'Mumbai');
  assert.ok(p[16].includes('"Aarav Patel" and "Aarav K. Patel"'));
  assert.ok(p[47].includes('Aarav Patel'));
  assert.ok(p[50].includes('Patel Enterprises Pvt. Ltd.'));
  assert.ok(p[56].includes('LN-2026-901'));
});

test('scanDocxBlanks detects underscores, [*], [---], bracket tags, and ignores horizontal dividers', async () => {
  const raw1 = await fs.readFile(path.resolve('public/templates/card-01.docx'));
  const detected1 = await scanDocxBlanks(raw1);
  assert.ok(detected1.length >= 15);
  assert.equal(
    detected1.some((d) => /^_{35,}$/.test(d.rawMatch)),
    false,
    'Standalone divider lines should not be flagged as blanks'
  );

  // Build synthetic docx containing [*] and [---] plus 75-char address underscore
  const syntheticXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="${W_NS}">
      <w:body>
        <w:p><w:r><w:t>Borrower Name: [*]</w:t></w:r></w:p>
        <w:p><w:r><w:t>Sanction Reference: [---]</w:t></w:r></w:p>
        <w:p><w:r><w:t>Address: ${'_'.repeat(75)} in Delhi</w:t></w:r></w:p>
        <w:p><w:r><w:t>${'_'.repeat(80)}</w:t></w:r></w:p>
      </w:body>
    </w:document>`;
  const zip = new JSZip();
  zip.file('word/document.xml', syntheticXml);
  const synBuf = await zip.generateAsync({ type: 'uint8array' });
  const synBlanks = await scanDocxBlanks(synBuf);
  assert.equal(synBlanks.length, 3);
  assert.equal(synBlanks[0].kind, 'bracket');
  assert.equal(synBlanks[1].kind, 'bracket');
  assert.equal(synBlanks[2].kind, 'underscore');

  const auto = buildAutoFieldsFromBlanks(synBlanks);
  assert.equal(auto.length, 3);
});
