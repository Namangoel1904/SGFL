import React, { useState } from 'react';
import { Check, KeyRound } from 'lucide-react';
import { changePasscode } from '../lib/workspaceClient';

interface SecurityViewProps {
  authToken: string;
  onBackToTemplates: () => void;
}

export const SecurityView: React.FC<SecurityViewProps> = ({
  authToken,
  onBackToTemplates,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword.trim().length < 4) {
      setError('New passcode must be at least 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passcode and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await changePasscode(authToken, currentPassword, newPassword);
      if (!res.ok) {
        setError(res.error || 'Failed to update passcode.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Workspace passcode updated. Use your new passcode next time you open this page.');
    } catch {
      setError('Unable to update passcode. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-xl mx-auto px-6 py-8">
      <div className="flex items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Workspace Passcode
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Single-user passcode required every time you open or reload the workspace.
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

      <form
        onSubmit={handleSubmit}
        className="mt-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div>
          <label
            htmlFor="current-passcode"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Current Passcode
          </label>
          <input
            id="current-passcode"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          />
        </div>

        <div>
          <label
            htmlFor="new-passcode"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            New Passcode
          </label>
          <input
            id="new-passcode"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={4}
            className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          />
        </div>

        <div>
          <label
            htmlFor="confirm-passcode"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Confirm New Passcode
          </label>
          <input
            id="confirm-passcode"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={4}
            className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2.5"
          >
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full h-10 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-colors"
        >
          <KeyRound className="w-4 h-4" aria-hidden="true" />
          <span>{submitting ? 'Updating...' : 'Update Workspace Passcode'}</span>
        </button>
      </form>
    </main>
  );
};
