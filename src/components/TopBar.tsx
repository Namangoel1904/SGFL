import React from 'react';
import { Lock } from 'lucide-react';

export type ActiveTab = 'templates' | 'profile' | 'security';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onLock: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onLock,
}) => {
  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'templates', label: 'Templates' },
    { id: 'profile', label: 'Shared Profile' },
    { id: 'security', label: 'Passcode' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-8">
        {/* Zone 1: Single-line Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('templates')}
          className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          <span className="sm:hidden">DraftFlow</span>
          <span className="hidden sm:inline">DraftFlow Studio</span>
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav aria-label="Primary" className="flex items-center gap-3 sm:gap-6">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-4 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? 'text-slate-900'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.id === 'profile' ? (
                  <>
                    <span className="sm:hidden">Profile</span>
                    <span className="hidden sm:inline">Shared Profile</span>
                  </>
                ) : (
                  item.label
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-900"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onLock}
            aria-label="Lock Session"
            className="px-2.5 sm:px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Lock Session</span>
          </button>
        </div>
      </div>
    </header>
  );
};
