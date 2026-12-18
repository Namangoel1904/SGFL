import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ArrowRight } from 'lucide-react';
import { type AuthSession, verifyPasscode } from '../lib/workspaceClient';

interface PasswordGateProps {
  onUnlock: (session: AuthSession) => void;
}

export const PasswordGate: React.FC<PasswordGateProps> = ({ onUnlock }) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Please enter your workspace passcode.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await verifyPasscode(password);
      if (!result.ok || !result.session) {
        setError(result.error || 'Incorrect passcode. Please try again.');
        return;
      }
      onUnlock(result.session);
    } catch {
      setError('Unable to verify passcode. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between px-6 py-10">
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900">
          DraftFlow Studio
        </span>
        <span className="text-xs text-slate-500">Protected Workspace</span>
      </div>

      <main className="w-full max-w-md mx-auto my-auto">
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center mb-6">
            <Lock className="w-5 h-5 text-slate-700" aria-hidden="true" />
          </div>

          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Unlock Document Workspace
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Enter your single-user passcode to access drafted templates, fill details, and export documents.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label
                htmlFor="workspace-passcode"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Workspace Passcode
              </label>
              <div className="relative">
                <input
                  id="workspace-passcode"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  autoFocus
                  autoComplete="current-password"
                  placeholder="Enter passcode"
                  className="w-full h-11 pl-3.5 pr-11 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide passcode' : 'Show passcode'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              <span>{submitting ? 'Verifying...' : 'Unlock Workspace'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-center text-xs text-slate-500">
        Session locks automatically on page reload · Zero external document processing
      </footer>
    </div>
  );
};
