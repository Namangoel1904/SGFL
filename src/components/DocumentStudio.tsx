import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import {
  ArrowLeft,
  Check,
  Download,
  FileDown,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { fillDocxTemplate } from '../lib/docxEngine';
import {
  downloadBlob,
  exportPreviewToPdf,
  sanitizeDownloadName,
} from '../lib/exportUtils';
import type {
  SharedBorrowerProfile,
  TemplateCard,
  TemplateField,
} from '../lib/types';
import { fetchTemplateDocxBuffer } from '../lib/workspaceClient';

interface DocumentStudioProps {
  card: TemplateCard;
  authToken: string;
  sharedProfile: SharedBorrowerProfile;
  initialValues: Record<string, string>;
  onChangeValues: (cardId: string, nextValues: Record<string, string>) => void;
  onUpdateCardMapping: (
    cardId: string,
    payload: { title: string; category: string; fields: TemplateField[] }
  ) => Promise<void>;
  onBack: () => void;
}

type ZoomLevel = 0.75 | 1 | 1.2;

export const DocumentStudio: React.FC<DocumentStudioProps> = ({
  card,
  authToken,
  sharedProfile,
  initialValues,
  onChangeValues,
  onUpdateCardMapping,
  onBack,
}) => {
  const [values, setValues] = useState<Record<string, string>>(initialValues);
  const [rawDocxBuffer, setRawDocxBuffer] = useState<ArrayBuffer | null>(null);
  const [filledBytes, setFilledBytes] = useState<Uint8Array | null>(null);
  const [loadingDocx, setLoadingDocx] = useState(true);
  const [renderingPreview, setRenderingPreview] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [doneBanner, setDoneBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoom, setZoom] = useState<ZoomLevel>(0.75);
  const [pageCount, setPageCount] = useState<number>(0);

  // Field Mapping editor mode (especially useful when uploading docs 03-12)
  const [mappingMode, setMappingMode] = useState(false);
  const [draftTitle, setDraftTitle] = useState(card.title);
  const [draftCategory, setDraftCategory] = useState(card.category);
  const [draftFields, setDraftFields] = useState<TemplateField[]>(card.fields);
  const [savingMapping, setSavingMapping] = useState(false);

  const previewHostRef = useRef<HTMLDivElement | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  // Sync local state if card changes
  useEffect(() => {
    setValues(initialValues);
    setDraftTitle(card.title);
    setDraftCategory(card.category);
    setDraftFields(card.fields);
    setDoneBanner(null);
    setMappingMode(false);
  }, [card, initialValues]);

  // Fetch original .docx binary from backend or static public/templates fallback
  useEffect(() => {
    let cancelled = false;
    setLoadingDocx(true);
    setErrorMsg(null);

    fetchTemplateDocxBuffer(card.id, authToken)
      .then((buf) => {
        if (!cancelled) {
          setRawDocxBuffer(buf);
          setLoadingDocx(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Failed to load template document.'
          );
          setLoadingDocx(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [card.id, authToken]);

  const activeFields = useMemo(
    () => (mappingMode ? draftFields : card.fields),
    [mappingMode, draftFields, card.fields]
  );

  // Render bytes into docx-preview container
  const renderDocxBytesToPreview = useCallback(async (bytes: Uint8Array) => {
    const host = previewHostRef.current;
    if (!host) return;

    setRenderingPreview(true);
    try {
      host.innerHTML = '';
      await renderAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), host, undefined, {
        className: 'docx',
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        ignoreLastRenderedPageBreak: false,
        experimental: false,
        useBase64URL: true,
      });
      const pages = host.querySelectorAll('section.docx').length;
      setPageCount(pages || 1);
    } catch (err) {
      console.error('Preview render failed:', err);
      setErrorMsg('Document preview failed to render. Download .DOCX remains available.');
    } finally {
      setRenderingPreview(false);
    }
  }, []);

  // Re-generate filled .docx & update live preview when inputs or buffer change
  const generateAndRender = useCallback(
    async (currentValues: Record<string, string>, showDoneToast = false) => {
      if (!rawDocxBuffer) return;
      try {
        const bytes = await fillDocxTemplate(rawDocxBuffer, card.fields, currentValues);
        setFilledBytes(bytes);
        await renderDocxBytesToPreview(bytes);
        if (showDoneToast) {
          const filledCount = card.fields.filter(
            (f) => (currentValues[f.key] ?? '').trim().length > 0
          ).length;
          setDoneBanner(
            `Updated ${filledCount} of ${card.fields.length} mapped inputs — ready for .DOCX and PDF download.`
          );
        }
      } catch (err) {
        console.error('Fill error:', err);
        setErrorMsg('Failed to update document fields.');
      }
    },
    [rawDocxBuffer, card.fields, renderDocxBytesToPreview]
  );

  // Initial render + debounced live update
  useEffect(() => {
    if (!rawDocxBuffer) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      void generateAndRender(values, false);
    }, 180);

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [rawDocxBuffer, values, generateAndRender]);

  const handleFieldChange = (key: string, val: string) => {
    const next = { ...values, [key]: val };
    setValues(next);
    onChangeValues(card.id, next);
    if (doneBanner) setDoneBanner(null);
  };

  const handleApplySharedProfile = () => {
    const next = { ...values };
    let applied = 0;
    for (const field of card.fields) {
      if (field.sharedKey) {
        const profileVal =
          sharedProfile[field.sharedKey as keyof SharedBorrowerProfile];
        if (profileVal && profileVal.trim()) {
          next[field.key] = profileVal.trim();
          applied++;
        }
      }
    }
    setValues(next);
    onChangeValues(card.id, next);
    if (applied > 0) {
      setDoneBanner(`Applied ${applied} saved values from Shared Borrower Profile.`);
    } else {
      setDoneBanner('No matching values found in Shared Borrower Profile yet.');
    }
  };

  const handleClear = () => {
    setValues({});
    onChangeValues(card.id, {});
    setDoneBanner(null);
  };

  const handleDoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await generateAndRender(values, true);
  };

  const handleDownloadDocx = async () => {
    if (!rawDocxBuffer) return;
    const bytes =
      filledBytes || (await fillDocxTemplate(rawDocxBuffer, card.fields, values));
    const borrowerSuffix = values.borrowerName ? `-${values.borrowerName}` : '';
    const fileName = sanitizeDownloadName(`${card.title}${borrowerSuffix}`, 'docx');
    downloadBlob(
      new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      fileName
    );
  };

  const handleDownloadPdf = async () => {
    if (!previewHostRef.current) return;
    setExportingPdf(true);
    setErrorMsg(null);
    try {
      // Ensure latest bytes are rendered before snapshot
      if (rawDocxBuffer && !filledBytes) {
        await generateAndRender(values, false);
      }
      const borrowerSuffix = values.borrowerName ? `-${values.borrowerName}` : '';
      const fileName = sanitizeDownloadName(`${card.title}${borrowerSuffix}`, 'pdf');
      await exportPreviewToPdf(previewHostRef.current, fileName);
    } catch (err) {
      console.error('PDF export error:', err);
      setErrorMsg('PDF generation failed. Please try again or download .DOCX.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSaveMapping = async () => {
    setSavingMapping(true);
    try {
      await onUpdateCardMapping(card.id, {
        title: draftTitle,
        category: draftCategory,
        fields: draftFields,
      });
      setMappingMode(false);
      setDoneBanner('Saved updated field mapping.');
    } finally {
      setSavingMapping(false);
    }
  };

  const filledCount = activeFields.filter(
    (f) => (values[f.key] ?? '').trim().length > 0
  ).length;
  const hasAnySharedMatch = card.fields.some(
    (f) =>
      f.sharedKey &&
      Boolean(sharedProfile[f.sharedKey as keyof SharedBorrowerProfile]?.trim())
  );

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-5">
      {/* Studio Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>All Templates</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono-tabular font-medium text-slate-700">
                Slot {String(card.slotNumber).padStart(2, '0')}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{card.category}</span>
            </div>
            <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
              {card.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hasAnySharedMatch && (
            <button
              type="button"
              onClick={handleApplySharedProfile}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Apply Shared Profile</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMappingMode((m) => !m)}
            className={`px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              mappingMode
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{mappingMode ? 'Back to Input Form' : 'Edit Field Mapping'}</span>
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Split Workspace: Single-Column Inputs (Left) + Live Document Preview & Export (Right) */}
      <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT PANE: Single Input Column */}
        <section
          aria-label={mappingMode ? 'Field mapping editor' : 'Document input form'}
          className="lg:col-span-5 xl:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col lg:max-h-[calc(100vh-175px)]"
        >
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                {mappingMode ? 'Field Mapping Configuration' : 'Document Inputs'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                {mappingMode
                  ? `${draftFields.length} mapped fields`
                  : `${filledCount} / ${card.fields.length} filled`}
              </p>
            </div>
          </div>

          {mappingMode ? (
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="space-y-3 pb-4 border-b border-slate-200">
                <div>
                  <label
                    htmlFor="map-card-title"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Template Card Title
                  </label>
                  <input
                    id="map-card-title"
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                  />
                </div>
                <div>
                  <label
                    htmlFor="map-card-cat"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Category
                  </label>
                  <input
                    id="map-card-cat"
                    type="text"
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value)}
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                  />
                </div>
              </div>

              {draftFields.map((field, idx) => (
                <div
                  key={field.key}
                  className="pb-4 border-b border-slate-100 last:border-b-0 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-mono-tabular">
                      Field {String(idx + 1).padStart(2, '0')} · {field.occurrences.length} blank
                      {field.occurrences.length === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftFields((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-xs text-red-600 hover:text-red-700"
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    value={field.label}
                    aria-label={`Label for field ${idx + 1}`}
                    onChange={(e) =>
                      setDraftFields((prev) =>
                        prev.map((f, i) =>
                          i === idx ? { ...f, label: e.target.value } : f
                        )
                      )
                    }
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                  />
                  {field.occurrences[0]?.contextSnippet && (
                    <p className="text-[11px] text-slate-500 font-mono-tabular truncate">
                      {field.occurrences[0].contextSnippet}
                    </p>
                  )}
                </div>
              ))}

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveMapping}
                  disabled={savingMapping}
                  className="flex-1 h-10 px-4 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors"
                >
                  {savingMapping ? 'Saving...' : 'Save Mapping'}
                </button>
                <button
                  type="button"
                  onClick={() => setMappingMode(false)}
                  className="h-10 px-4 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleDoneSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 overflow-y-auto space-y-4 flex-1">
                {card.fields.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    No fillable blanks were detected in this document.
                  </p>
                ) : (
                  card.fields.map((field) => (
                    <div key={field.key}>
                      <div className="flex items-baseline justify-between gap-2 mb-1">
                        <label
                          htmlFor={`input-${field.key}`}
                          className="block text-xs font-medium text-slate-800"
                        >
                          {field.label}
                        </label>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {field.required ? 'Required' : 'Optional'}
                        </span>
                      </div>
                      <input
                        id={`input-${field.key}`}
                        type={field.inputType}
                        value={values[field.key] ?? ''}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 transition-colors"
                      />
                      {field.hint && (
                        <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                          {field.hint}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 border-t border-slate-200 bg-slate-50/80 rounded-b-xl space-y-2.5">
                {doneBanner && (
                  <div
                    role="status"
                    className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{doneBanner}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loadingDocx}
                  className="w-full h-10 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>Done — Apply to Document</span>
                </button>
              </div>
            </form>
          )}
        </section>

        {/* RIGHT PANE: Live Preview + Export Actions */}
        <section
          aria-label="Live document preview"
          className="lg:col-span-7 xl:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col lg:h-[calc(100vh-175px)]"
        >
          {/* Preview Toolbar */}
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span className="font-display text-sm font-semibold text-slate-900">
                Live Preview
              </span>
              {pageCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {pageCount} page{pageCount === 1 ? '' : 's'}
                  </span>
                </>
              )}
              {renderingPreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500">Updating...</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Zoom Switch */}
              <div
                role="group"
                aria-label="Preview zoom"
                className="flex items-center gap-0.5 p-0.5 bg-slate-100 border border-slate-200 rounded-lg"
              >
                {([0.75, 1, 1.2] as ZoomLevel[]).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoom(z)}
                    className={`px-2.5 py-1 text-xs font-mono-tabular rounded-md transition-colors ${
                      zoom === z
                        ? 'bg-white text-slate-900 font-medium shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {Math.round(z * 100)}%
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleDownloadDocx}
                disabled={loadingDocx || !rawDocxBuffer}
                className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download .DOCX</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={loadingDocx || exportingPdf || !rawDocxBuffer}
                className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{exportingPdf ? 'Building PDF...' : 'Download PDF'}</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mx-5 mt-4 px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg"
            >
              {errorMsg}
            </div>
          )}

          {/* Rendered DOCX Canvas */}
          <div className="flex-1 overflow-auto bg-slate-100/90 rounded-b-xl relative">
            {loadingDocx ? (
              <div className="h-full min-h-[420px] flex items-center justify-center text-sm text-slate-500">
                Loading original document formatting...
              </div>
            ) : (
              <div className="w-full overflow-x-auto flex justify-center">
                <div
                  data-zoom-layer="true"
                  style={{ zoom }}
                >
                  <div
                    ref={previewHostRef}
                    data-testid="docx-live-preview"
                    className="docx-preview-host"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
