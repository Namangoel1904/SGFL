export type BlankKind =
  | 'underscore'
  | 'dotted'
  | 'bracket'
  | 'hyphen_run'
  | 'exact_text'
  | 'after_prefix'
  | 'empty_cell';

export interface BlankOccurrence {
  id: string;
  partPath: string; // e.g. 'word/document.xml', 'word/footer2.xml', 'word/header1.xml'
  paragraphIndex: number; // 0-based index among <w:p> in that part
  kind: BlankKind;
  matchIndexInParagraph: number; // 0-based index of the match within that paragraph
  rawMatch: string;
  needsLeadingSpace?: boolean;
  needsTrailingSpace?: boolean;
  valuePrefix?: string; // optional literal prefix when replacing e.g. 'Rs. '
  valueSuffix?: string; // optional literal suffix when replacing e.g. '/-'
  contextSnippet: string;
}

export type FieldInputType = 'text' | 'date' | 'email' | 'tel' | 'number';

export interface TemplateField {
  key: string;
  label: string;
  placeholder: string;
  inputType: FieldInputType;
  required: boolean;
  sharedKey?: string;
  hint?: string;
  occurrences: BlankOccurrence[];
}

export interface TemplateCard {
  slotNumber: number;
  id: string;
  title: string;
  category: string;
  description: string;
  status: 'ready' | 'empty';
  fileName?: string;
  fields: TemplateField[];
  updatedAt?: string;
}

export interface SharedBorrowerProfile {
  borrowerName: string;
  borrowerAddress: string;
  attentionName: string;
  refNo: string;
  letterDate: string;
  earlierSanctionNo: string;
  earlierSanctionDate: string;
  sgflName: string;
  sgflDesignation: string;
  sgflPhone: string;
  sgflEmail: string;
  place: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  branch: string;
  cinOrPan: string;
  facilityType: string;
  sanctionedAmount: string;
  sanctionedAmountWords: string;
}

export interface DetectedBlank {
  id: string;
  partPath: string;
  paragraphIndex: number;
  kind: BlankKind;
  matchIndexInParagraph: number;
  rawMatch: string;
  suggestedLabel: string;
  suggestedKey: string;
  suggestedType: FieldInputType;
  needsLeadingSpace: boolean;
  needsTrailingSpace?: boolean;
  contextSnippet: string;
}
