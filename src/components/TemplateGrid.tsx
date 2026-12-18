import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  FileText,
  FolderUp,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import type { SharedBorrowerProfile, TemplateCard } from '../lib/types';

interface TemplateGridProps {
  cards: TemplateCard[];
  profile: SharedBorrowerProfile;
  uploadingCardId: string | null;
  uploadError: string | null;
  onSelectCard: (card: TemplateCard) => void;
  onUploadDocx: (cardId: string, file: File) => void;
  onResetCard: (cardId: string) => void;
  onOpenProfile: () => void;
}

type StatusFilter = 'all' | 'ready' | 'empty';

export const TemplateGrid: React.FC<TemplateGridProps> = ({
  cards,
  profile,
  uploadingCardId,
  uploadError,
  onSelectCard,
  onUploadDocx,
  onResetCard,
  onOpenProfile,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const targetUploadIdRef = useRef<string | null>(null);

  const readyCount = cards.filter((c) => c.status === 'ready').length;
  const emptyCount = cards.length - readyCount;
  const hasSavedProfile = Object.values(profile).some((v) => v.trim().length > 0);

  const filteredCards = cards.filter((c) => {
    if (filter !== 'all' && c.status !== filter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.title.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      String(c.slotNumber).padStart(2, '0').includes(q)
    );
  });

  const triggerUploadPicker = (cardId: string) => {
    targetUploadIdRef.current = cardId;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const cardId = targetUploadIdRef.current;
    if (file && cardId) {
      onUploadDocx(cardId, file);
    }
  };

  return (
    <main className="max-w-[1440px] mx-auto px-6 py-8">
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Page Heading & Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Document Templates
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Select a drafted template to fill all mapped blanks in one column, preview with original formatting and logos, and export as .docx or PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search 12 drafts..."
              aria-label="Search document templates"
              className="h-9 w-56 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
            />
          </div>

          <div
            role="group"
            aria-label="Filter templates by status"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
          >
            {(
              [
                { id: 'all', label: `All (${cards.length})` },
                { id: 'ready', label: `Ready (${readyCount})` },
                { id: 'empty', label: `Pending (${emptyCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Shared Profile Strip */}
      <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white border border-slate-200 rounded-lg">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
          <span className="font-medium text-slate-900">Shared Borrower Profile</span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span>
            {hasSavedProfile
              ? `Active for ${profile.borrowerName || 'saved entity'} — apply in 1 click inside any template`
              : 'Save recurring borrower, sanction, and bank details once to auto-fill across all 12 drafts'}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenProfile}
          className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          {hasSavedProfile ? 'Edit Shared Profile' : 'Set Shared Profile'}
        </button>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="mt-4 px-4 py-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg"
        >
          {uploadError}
        </div>
      )}

      {/* 12-Card Grid */}
      {filteredCards.length === 0 ? (
        <div className="mt-8 bg-white border border-slate-200 rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-slate-900">No templates match your filter</p>
          <p className="mt-1 text-xs text-slate-500">
            Clear your search query or switch back to All templates.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setFilter('all');
            }}
            className="mt-4 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Show All 12 Templates
          </button>
        </div>
      ) : (
        <div
          data-testid="template-cards-grid"
          className="mt-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5"
        >
          {filteredCards.map((card) => {
            const slotLabel = String(card.slotNumber).padStart(2, '0');
            const totalOccurrences = card.fields.reduce(
              (sum, f) => sum + f.occurrences.length,
              0
            );
            const isUploading = uploadingCardId === card.id;
            const isDragOver = dragOverId === card.id;

            return (
              <article
                key={card.id}
                data-testid={`template-card-${card.id}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverId(card.id);
                }}
                onDragLeave={() => setDragOverId(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverId(null);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) {
                    onUploadDocx(card.id, dropped);
                  }
                }}
                className={`flex flex-col justify-between bg-white border rounded-xl p-5 transition-colors ${
                  isDragOver
                    ? 'border-blue-600 bg-blue-50/30'
                    : card.status === 'ready'
                      ? 'border-slate-200 hover:border-slate-300'
                      : 'border-dashed border-slate-300 hover:border-slate-400'
                }`}
              >
                <div>
                  {/* Quiet unboxed kicker metadata (zero-pill rule) */}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-tabular font-medium text-slate-700">
                        {slotLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{card.category}</span>
                    </div>
                    <span
                      className={`font-medium shrink-0 ${
                        card.status === 'ready' ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {card.status === 'ready' ? 'Ready' : 'Pending'}
                    </span>
                  </div>

                  {/* Card Title & Description */}
                  <h2 className="mt-2.5 font-display text-base font-semibold text-slate-900 leading-snug">
                    {card.title}
                  </h2>
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed line-clamp-2">
                    {card.description}
                  </p>
                </div>

                {/* Card Footer */}
                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                  {card.status === 'ready' ? (
                    <>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 font-mono-tabular min-w-0">
                        <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="whitespace-nowrap">
                          {card.fields.length} inputs
                          <span className="hidden sm:inline"> · {totalOccurrences} blanks</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => triggerUploadPicker(card.id)}
                          disabled={isUploading}
                          title={`Replace .docx for ${card.title}`}
                          aria-label={`Replace .docx for ${card.title}`}
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                        >
                          <FolderUp className="w-4 h-4" aria-hidden="true" />
                        </button>
                        {card.fileName && card.fileName !== `${card.id}.docx` && (
                          <button
                            type="button"
                            onClick={() => onResetCard(card.id)}
                            title={`Restore default template ${slotLabel}`}
                            aria-label={`Restore default template ${slotLabel}`}
                            className="p-2 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                          >
                            <RotateCcw className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectCard(card)}
                          className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                        >
                          <span>Fill Document</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="text-xs text-slate-500 truncate">
                        {isUploading ? 'Scanning blanks...' : 'Drop .docx or upload'}
                      </span>
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => triggerUploadPicker(card.id)}
                        className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{isUploading ? 'Scanning...' : `Upload Draft ${slotLabel}`}</span>
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
};
