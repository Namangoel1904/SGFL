import React, { useState } from 'react';
import { Check, Save } from 'lucide-react';
import type { SharedBorrowerProfile } from '../lib/types';

interface SharedProfileViewProps {
  profile: SharedBorrowerProfile;
  onSave: (next: SharedBorrowerProfile) => Promise<void>;
  onBackToTemplates: () => void;
}

const PROFILE_FIELDS: Array<{
  key: keyof SharedBorrowerProfile;
  label: string;
  placeholder: string;
  group: 'Borrower & Sanction' | 'SGFL Signatory' | 'Bank Remittance';
}> = [
  {
    key: 'borrowerName',
    label: 'Borrower / Firm Name (M/s)',
    placeholder: 'e.g. Apex Auto Traders Pvt. Ltd.',
    group: 'Borrower & Sanction',
  },
  {
    key: 'borrowerAddress',
    label: 'Registered Address',
    placeholder: 'e.g. Plot 42, Okhla Phase III, New Delhi',
    group: 'Borrower & Sanction',
  },
  {
    key: 'attentionName',
    label: 'Authorized Signatory / Attention (Mr/Ms)',
    placeholder: 'e.g. Rajesh Kumar Sharma',
    group: 'Borrower & Sanction',
  },
  {
    key: 'refNo',
    label: 'Current Sanction Letter Ref. No.',
    placeholder: 'e.g. SGFL/DF/2026-27/1042',
    group: 'Borrower & Sanction',
  },
  {
    key: 'letterDate',
    label: 'Letter / Request Date',
    placeholder: 'e.g. 18/12/2026',
    group: 'Borrower & Sanction',
  },
  {
    key: 'place',
    label: 'Execution Place',
    placeholder: 'e.g. New Delhi',
    group: 'Borrower & Sanction',
  },
  {
    key: 'cinOrPan',
    label: 'CIN / PAN',
    placeholder: 'e.g. U74999DL2018PTC123456',
    group: 'Borrower & Sanction',
  },
  {
    key: 'facilityType',
    label: 'Credit Facility Type',
    placeholder: 'e.g. Dealer Finance Facility',
    group: 'Borrower & Sanction',
  },
  {
    key: 'sanctionedAmount',
    label: 'Sanctioned Facility Amount (INR)',
    placeholder: 'e.g. Rs. 2,50,00,000/-',
    group: 'Borrower & Sanction',
  },
  {
    key: 'sanctionedAmountWords',
    label: 'Sanctioned Amount (In Words)',
    placeholder: 'e.g. Rupees Two Crore Fifty Lakh Only',
    group: 'Borrower & Sanction',
  },
  {
    key: 'earlierSanctionNo',
    label: 'Earlier Sanction Letter No.',
    placeholder: 'e.g. SGFL/DF/2025-26/0819',
    group: 'Borrower & Sanction',
  },
  {
    key: 'earlierSanctionDate',
    label: 'Earlier Sanction Letter Date',
    placeholder: 'e.g. 14/01/2026',
    group: 'Borrower & Sanction',
  },
  {
    key: 'sgflName',
    label: 'SGFL Signatory Name',
    placeholder: 'e.g. Vikramaditya Mehta',
    group: 'SGFL Signatory',
  },
  {
    key: 'sgflDesignation',
    label: 'SGFL Signatory Designation',
    placeholder: 'e.g. Vice President – Dealer Finance',
    group: 'SGFL Signatory',
  },
  {
    key: 'sgflPhone',
    label: 'SGFL Contact Phone No.',
    placeholder: 'e.g. +91 98110 44210',
    group: 'SGFL Signatory',
  },
  {
    key: 'sgflEmail',
    label: 'SGFL Email ID',
    placeholder: 'e.g. vikram@sgfinserve.com',
    group: 'SGFL Signatory',
  },
  {
    key: 'bankName',
    label: 'Beneficiary Bank Name',
    placeholder: 'e.g. HDFC Bank Limited',
    group: 'Bank Remittance',
  },
  {
    key: 'accountNumber',
    label: 'Bank Account Number',
    placeholder: 'e.g. 50200048192034',
    group: 'Bank Remittance',
  },
  {
    key: 'ifscCode',
    label: 'IFSC Code',
    placeholder: 'e.g. HDFC0000492',
    group: 'Bank Remittance',
  },
  {
    key: 'branch',
    label: 'Bank Branch',
    placeholder: 'e.g. Connaught Place, New Delhi',
    group: 'Bank Remittance',
  },
];

export const SharedProfileView: React.FC<SharedProfileViewProps> = ({
  profile,
  onSave,
  onBackToTemplates,
}) => {
  const [form, setForm] = useState<SharedBorrowerProfile>(profile);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      await onSave(form);
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  const groups: Array<'Borrower & Sanction' | 'SGFL Signatory' | 'Bank Remittance'> = [
    'Borrower & Sanction',
    'SGFL Signatory',
    'Bank Remittance',
  ];

  return (
    <main className="max-w-4xl mx-auto px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Shared Borrower Profile
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Store recurring borrower, sanction, and bank details once. Apply them across any of your 12 document templates in one click.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToTemplates}
          className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
        >
          Back to Templates
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-6 space-y-8">
        {groups.map((group) => {
          const items = PROFILE_FIELDS.filter((f) => f.group === group);
          return (
            <section
              key={group}
              className="bg-white border border-slate-200 rounded-xl p-6"
            >
              <h2 className="font-display text-sm font-semibold text-slate-900 pb-4 border-b border-slate-100">
                {group}
              </h2>
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                {items.map((item) => (
                  <div key={item.key}>
                    <label
                      htmlFor={`profile-${item.key}`}
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      {item.label}
                    </label>
                    <input
                      id={`profile-${item.key}`}
                      type="text"
                      value={form[item.key]}
                      onChange={(e) => {
                        setForm((prev) => ({
                          ...prev,
                          [item.key]: e.target.value,
                        }));
                        setSaved(false);
                      }}
                      placeholder={item.placeholder}
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
                    />
                  </div>
                ))}
              </div>
            </section>
          );
        })}

        <div className="flex items-center justify-between gap-4 pt-2">
          <div>
            {saved && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <Check className="w-4 h-4" aria-hidden="true" />
                Shared Borrower Profile saved
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg flex items-center gap-2 transition-colors"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Shared Profile'}</span>
          </button>
        </div>
      </form>
    </main>
  );
};
