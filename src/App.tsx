import { useCallback, useEffect, useState } from 'react';
import { DocumentStudio } from './components/DocumentStudio';
import { PasswordGate } from './components/PasswordGate';
import { SecurityView } from './components/SecurityView';
import { SharedProfileView } from './components/SharedProfileView';
import { TemplateGrid } from './components/TemplateGrid';
import { type ActiveTab, TopBar } from './components/TopBar';
import { DEFAULT_SHARED_PROFILE } from './lib/templateSchemas';
import type {
  SharedBorrowerProfile,
  TemplateCard,
  TemplateField,
} from './lib/types';
import {
  type AuthSession,
  loadWorkspace,
  logoutWorkspace,
  resetTemplateCard,
  saveSharedProfile,
  updateTemplateCardMapping,
  uploadTemplateDocx,
} from './lib/workspaceClient';

export default function App() {
  // Auth session kept strictly in memory so every fresh landing/reload requires passcode
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('templates');
  const [cards, setCards] = useState<TemplateCard[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [profile, setProfile] = useState<SharedBorrowerProfile>(DEFAULT_SHARED_PROFILE);
  const [draftValuesByCard, setDraftValuesByCard] = useState<
    Record<string, Record<string, string>>
  >({});
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [uploadingCardId, setUploadingCardId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const authToken = authSession?.token ?? null;

  const loadWorkspaceData = useCallback(async (token: string) => {
    setLoadingWorkspace(true);
    try {
      const data = await loadWorkspace(token);
      if (data.unauthorized) {
        setAuthSession(null);
        return;
      }
      setCards(data.cards);
      setProfile(data.profile);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (authToken) {
      void loadWorkspaceData(authToken);
    }
  }, [authToken, loadWorkspaceData]);

  const handleLock = async () => {
    if (authToken) {
      void logoutWorkspace(authToken);
    }
    setAuthSession(null);
    setSelectedCardId(null);
    setActiveTab('templates');
  };

  const handleUploadDocx = async (cardId: string, file: File) => {
    if (!authToken) return;
    if (!file.name.toLowerCase().endsWith('.docx')) {
      setUploadError('Please upload a valid .docx Word document.');
      return;
    }

    setUploadingCardId(cardId);
    setUploadError(null);
    try {
      const res = await uploadTemplateDocx(cardId, file, authToken);
      if (!res.ok || !res.card) {
        setUploadError(res.error || 'Failed to upload .docx template.');
        return;
      }
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? res.card! : c))
      );
      setSelectedCardId(cardId);
      setActiveTab('templates');
    } catch {
      setUploadError('Upload failed. Please verify the .docx file and retry.');
    } finally {
      setUploadingCardId(null);
    }
  };

  const handleResetCard = async (cardId: string) => {
    if (!authToken) return;
    const restored = await resetTemplateCard(cardId, authToken);
    if (restored) {
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? restored : c))
      );
      if (selectedCardId === cardId) setSelectedCardId(null);
    }
  };

  const handleUpdateCardMapping = async (
    cardId: string,
    payload: { title: string; category: string; fields: TemplateField[] }
  ) => {
    if (!authToken) return;
    const updated = await updateTemplateCardMapping(cardId, payload, authToken);
    if (updated) {
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? updated : c))
      );
    }
  };

  const handleSaveProfile = async (next: SharedBorrowerProfile) => {
    if (!authToken) return;
    const saved = await saveSharedProfile(next, authToken);
    if (saved) {
      setProfile(saved);
    }
  };

  if (!authSession) {
    return <PasswordGate onUnlock={(session) => setAuthSession(session)} />;
  }

  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedCardId(null);
        }}
        onLock={handleLock}
      />

      {loadingWorkspace && cards.length === 0 ? (
        <div className="max-w-[1440px] mx-auto px-6 py-16">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-44 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
              />
            ))}
          </div>
        </div>
      ) : activeTab === 'profile' ? (
        <SharedProfileView
          profile={profile}
          onSave={handleSaveProfile}
          onBackToTemplates={() => setActiveTab('templates')}
        />
      ) : activeTab === 'security' ? (
        <SecurityView
          authToken={authSession.token}
          canChangeInApp={authSession.canChangeInApp}
          managedBy={authSession.managedBy}
          onBackToTemplates={() => setActiveTab('templates')}
        />
      ) : selectedCard && selectedCard.status === 'ready' ? (
        <DocumentStudio
          card={selectedCard}
          authToken={authSession.token}
          sharedProfile={profile}
          initialValues={draftValuesByCard[selectedCard.id] ?? {}}
          onChangeValues={(id, next) =>
            setDraftValuesByCard((prev) => ({ ...prev, [id]: next }))
          }
          onUpdateCardMapping={handleUpdateCardMapping}
          onBack={() => setSelectedCardId(null)}
        />
      ) : (
        <TemplateGrid
          cards={cards}
          profile={profile}
          uploadingCardId={uploadingCardId}
          uploadError={uploadError}
          onSelectCard={(card) => setSelectedCardId(card.id)}
          onUploadDocx={handleUploadDocx}
          onResetCard={handleResetCard}
          onOpenProfile={() => setActiveTab('profile')}
        />
      )}
    </div>
  );
}
