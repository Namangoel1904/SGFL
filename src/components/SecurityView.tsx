import React, { useState } from 'react';
import { Check, KeyRound, ShieldCheck } from 'lucide-react';
import { type AuthManagedBy, changePasscode } from '../lib/workspaceClient';

interface SecurityViewProps {
  authToken: string;
  canChangeInApp: boolean;
  managedBy: AuthManagedBy;
  onBackToTemplates: () => void;
}

export const SecurityView: React.FC<SecurityViewProps> = ({
  authToken,
  canChangeInApp,
  managedBy,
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

    const trimmedNew = newPassword.trim();
    const trimmedConfirm = confirmPassword.trim();

    if (trimmedNew.length < 4) {
      setError('New passcode must be at least 4 characters.');
      return;
    }
    if (trimmedNew !== trimmedConfirm) {
      setError('New passcode and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await changePasscode(authToken, currentPassword, trimmedNew);
      if (!res.ok) {
        setError(res.error || 'Failed to update passcode.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(
        'Workspace passcode updated on the server. All users can now log in with the new passcode.'
      );
    } catch {
      setError('Unable to update passcode. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const isNetlifyMode = managedBy === 'netlify-env' || managedBy === 'netlify-default';

  return (
    <main className="max-w-xl mx-auto px-6 py-8">
      <div className="flex items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Workspace Passcode
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Single-user passcode required every time anyone opens or reloads the workspace.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToTemplates}
          className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          Back to Templates
        </button>
      </div>

      {!canChangeInApp ? (
        <section className="mt-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-slate-700" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                {isNetlifyMode
                  ? 'Passcode Managed in Netlify Environment Variables'
                  : 'Passcode Managed by Environment Secret'}
              </h2>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {managedBy === 'netlify-env'
                  ? 'Your workspace passcode is synced centrally through APP_PASSWORD on Netlify so every device and user shares the exact same password.'
                  : managedBy === 'netlify-default'
                    ? 'The default workspace passcode is currently active because APP_PASSWORD has not been configured in Netlify yet.'
                    : 'Your passcode is currently controlled by the APP_PASSWORD environment secret.'}
              </p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs text-slate-700">
            <p className="font-medium text-slate-900">
              How to check or update the shared passcode in Netlify:
            </p>
            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
              <li>
                Open your site in the Netlify Dashboard and go to{' '}
                <span className="font-medium text-slate-900">
                  Site configuration → Environment variables
                </span>
                .
              </li>
              <li>
                View or edit the{' '}
                <code className="font-mono-tabular px-1.5 py-0.5 bg-white border border-slate-200 rounded text-slate-900">
                  APP_PASSWORD
                </code>{' '}
                variable (click Reveal value in Netlify to check the latest password).
              </li>
              <li>
                Trigger a redeploy under{' '}
                <span className="font-medium text-slate-900">
                  Deploys → Trigger deploy → Deploy site
                </span>{' '}
                for the updated passcode to take effect for all users.
              </li>
            </ol>
          </div>
        </section>
      ) : (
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
      )}
    </main>
  );
};
