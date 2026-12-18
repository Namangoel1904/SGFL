import { buildAutoFieldsFromBlanks, scanDocxBlanks } from './docxEngine';
import { DEFAULT_SHARED_PROFILE, INITIAL_TEMPLATE_CARDS } from './templateSchemas';
import type { SharedBorrowerProfile, TemplateCard, TemplateField } from './types';

const LEGACY_PASSCODE_KEY = 'draftflow_passcode_sha256';
const LS_CARDS_KEY = 'draftflow_cards_v2';
const LS_PROFILE_KEY = 'draftflow_profile_v2';
const IDB_NAME = 'draftflow_static_store';
const IDB_STORE = 'docx_files';

export type AuthManagedBy = 'server' | 'env' | 'netlify-env' | 'netlify-default';

export interface AuthSession {
  token: string;
  canChangeInApp: boolean;
  managedBy: AuthManagedBy;
}

// Track whether /api/templates & /api/profile are served by Express or static hosting
let dataBackend: 'unknown' | 'express' | 'static' = 'unknown';

function clearLegacyBrowserPasscode(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LEGACY_PASSCODE_KEY);
    }
  } catch {
    // ignore storage access restrictions
  }
}

function readStaticCards(): TemplateCard[] {
  try {
    const raw = localStorage.getItem(LS_CARDS_KEY);
    if (!raw) return INITIAL_TEMPLATE_CARDS;
    const parsed = JSON.parse(raw) as TemplateCard[];
    if (!Array.isArray(parsed) || parsed.length !== 12) return INITIAL_TEMPLATE_CARDS;
    return parsed;
  } catch {
    return INITIAL_TEMPLATE_CARDS;
  }
}

function writeStaticCards(cards: TemplateCard[]): void {
  try {
    localStorage.setItem(LS_CARDS_KEY, JSON.stringify(cards));
  } catch {
    // ignore quota errors
  }
}

function openDocxDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetDocx(cardId: string): Promise<ArrayBuffer | null> {
  const db = await openDocxDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(cardId);
    req.onsuccess = () => {
      const result = req.result;
      resolve(result instanceof ArrayBuffer ? result : null);
    };
    req.onerror = () => resolve(null);
  });
}

async function idbPutDocx(cardId: string, buf: ArrayBuffer): Promise<void> {
  const db = await openDocxDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(buf, cardId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function idbDeleteDocx(cardId: string): Promise<void> {
  const db = await openDocxDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(cardId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export async function verifyPasscode(
  password: string
): Promise<{ ok: boolean; session?: AuthSession; error?: string }> {
  clearLegacyBrowserPasscode();
  const trimmed = password.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please enter your workspace passcode.' };
  }

  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: trimmed }),
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return {
        ok: false,
        error:
          'Authentication service is unreachable. Deploy with Netlify Functions or run the app server.',
      };
    }

    const data = await res.json();
    if (!res.ok || !data.token) {
      return {
        ok: false,
        error: data.error || 'Incorrect passcode. Please try again.',
      };
    }

    return {
      ok: true,
      session: {
        token: data.token as string,
        canChangeInApp: Boolean(data.canChangeInApp),
        managedBy: (data.managedBy as AuthManagedBy) || 'server',
      },
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach workspace authentication service. Please retry.',
    };
  }
}

export async function logoutWorkspace(token: string): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // ignore
  }
}

export async function changePasscode(
  token: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        currentPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      }),
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return {
        ok: false,
        error: 'Update APP_PASSWORD in Netlify Environment Variables to change the shared passcode.',
      };
    }
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to update passcode.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to update passcode. Please retry.' };
  }
}

export async function loadWorkspace(token: string): Promise<{
  unauthorized?: boolean;
  cards: TemplateCard[];
  profile: SharedBorrowerProfile;
}> {
  if (dataBackend !== 'static') {
    try {
      const [tplRes, profRes] = await Promise.all([
        fetch('/api/templates', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/profile', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const tplCt = tplRes.headers.get('content-type') || '';
      if (tplCt.includes('application/json')) {
        dataBackend = 'express';
        if (tplRes.status === 401 || profRes.status === 401) {
          return { unauthorized: true, cards: [], profile: DEFAULT_SHARED_PROFILE };
        }
        const cards = tplRes.ok ? ((await tplRes.json()).cards as TemplateCard[]) : [];
        const profile = profRes.ok
          ? ({
              ...DEFAULT_SHARED_PROFILE,
              ...(await profRes.json()).profile,
            } as SharedBorrowerProfile)
          : DEFAULT_SHARED_PROFILE;
        return { cards, profile };
      }
      dataBackend = 'static';
    } catch {
      dataBackend = 'static';
    }
  }

  const cards = readStaticCards();
  let profile = DEFAULT_SHARED_PROFILE;
  try {
    const raw = localStorage.getItem(LS_PROFILE_KEY);
    if (raw) {
      profile = {
        ...DEFAULT_SHARED_PROFILE,
        ...(JSON.parse(raw) as Partial<SharedBorrowerProfile>),
      };
    }
  } catch {
    profile = DEFAULT_SHARED_PROFILE;
  }
  return { cards, profile };
}

export async function fetchTemplateDocxBuffer(
  cardId: string,
  token: string
): Promise<ArrayBuffer> {
  if (dataBackend === 'express') {
    const res = await fetch(`/api/templates/${cardId}/docx`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('Unable to load template document.');
    return res.arrayBuffer();
  }

  const customBuf = await idbGetDocx(cardId);
  if (customBuf) return customBuf;

  const res = await fetch(`/templates/${cardId}.docx`);
  if (!res.ok) {
    throw new Error('Unable to load bundled template document.');
  }
  return res.arrayBuffer();
}

export async function uploadTemplateDocx(
  cardId: string,
  file: File,
  token: string
): Promise<{ ok: boolean; card?: TemplateCard; error?: string }> {
  if (dataBackend === 'express') {
    const base64Data = await readFileAsBase64(file);
    const res = await fetch(`/api/templates/${cardId}/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        fileName: file.name,
        base64Data,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to upload .docx template.' };
    }
    return { ok: true, card: data.card as TemplateCard };
  }

  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return { ok: false, error: 'Uploaded file is not a valid .docx document.' };
    }
    const detected = await scanDocxBlanks(buffer);
    const autoFields = buildAutoFieldsFromBlanks(detected);
    await idbPutDocx(cardId, buffer);

    const cards = readStaticCards();
    const idx = cards.findIndex((c) => c.id === cardId);
    if (idx === -1) {
      return { ok: false, error: 'Template slot not found' };
    }

    const cleanTitle = file.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim();
    const updatedCard: TemplateCard = {
      ...cards[idx],
      title: cleanTitle || cards[idx].title,
      category:
        cards[idx].category === 'Awaiting .docx' ? 'Custom Draft' : cards[idx].category,
      description: `${autoFields.length} mapped input field${autoFields.length === 1 ? '' : 's'} detected from ${detected.length} blank${detected.length === 1 ? '' : 's'}.`,
      status: 'ready',
      fileName: file.name,
      fields: autoFields,
      updatedAt: new Date().toISOString(),
    };
    const nextCards = cards.map((c) => (c.id === cardId ? updatedCard : c));
    writeStaticCards(nextCards);
    return { ok: true, card: updatedCard };
  } catch {
    return { ok: false, error: 'Failed to parse uploaded .docx template.' };
  }
}

export async function resetTemplateCard(
  cardId: string,
  token: string
): Promise<TemplateCard | null> {
  if (dataBackend === 'express') {
    const res = await fetch(`/api/templates/${cardId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.card as TemplateCard;
  }

  await idbDeleteDocx(cardId);
  const builtIn = INITIAL_TEMPLATE_CARDS.find((c) => c.id === cardId);
  if (!builtIn) return null;
  const restored: TemplateCard = { ...builtIn, updatedAt: new Date().toISOString() };
  const nextCards = readStaticCards().map((c) => (c.id === cardId ? restored : c));
  writeStaticCards(nextCards);
  return restored;
}

export async function updateTemplateCardMapping(
  cardId: string,
  payload: { title: string; category: string; fields: TemplateField[] },
  token: string
): Promise<TemplateCard | null> {
  if (dataBackend === 'express') {
    const res = await fetch(`/api/templates/${cardId}/fields`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.card as TemplateCard;
  }

  const cards = readStaticCards();
  const idx = cards.findIndex((c) => c.id === cardId);
  if (idx === -1) return null;
  const updated: TemplateCard = {
    ...cards[idx],
    title: payload.title.trim() || cards[idx].title,
    category: payload.category.trim() || cards[idx].category,
    fields: payload.fields,
    updatedAt: new Date().toISOString(),
  };
  writeStaticCards(cards.map((c) => (c.id === cardId ? updated : c)));
  return updated;
}

export async function saveSharedProfile(
  next: SharedBorrowerProfile,
  token: string
): Promise<SharedBorrowerProfile | null> {
  if (dataBackend === 'express') {
    const res = await fetch('/api/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ profile: next }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.profile as SharedBorrowerProfile;
  }

  const merged: SharedBorrowerProfile = { ...DEFAULT_SHARED_PROFILE, ...next };
  try {
    localStorage.setItem(LS_PROFILE_KEY, JSON.stringify(merged));
  } catch {
    // ignore
  }
  return merged;
}
