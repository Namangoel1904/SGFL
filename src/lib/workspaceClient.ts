import { buildAutoFieldsFromBlanks, scanDocxBlanks } from './docxEngine';
import { DEFAULT_SHARED_PROFILE, INITIAL_TEMPLATE_CARDS } from './templateSchemas';
import type { SharedBorrowerProfile, TemplateCard, TemplateField } from './types';

// SHA-256 hex digest of default workspace passcode
const DEFAULT_PASSCODE_SHA256 =
  '124e52ee78fa7c2329dcf26947e4ea17958b060bf93179e2fa97a3357550f1b3';

const LS_PASSCODE_HASH = 'draftflow_passcode_sha256';
const LS_CARDS_KEY = 'draftflow_cards_v2';
const LS_PROFILE_KEY = 'draftflow_profile_v2';
const IDB_NAME = 'draftflow_static_store';
const IDB_STORE = 'docx_files';

let backendMode: 'unknown' | 'express' | 'static' = 'unknown';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (typeof globalThis.crypto?.subtle?.digest === 'function') {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Minimal pure-JS SHA-256 fallback if WebCrypto subtle is unavailable
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) W[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
      const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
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

async function verifyPasscodeStatic(
  password: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  const storedHash =
    (typeof localStorage !== 'undefined' && localStorage.getItem(LS_PASSCODE_HASH)) ||
    DEFAULT_PASSCODE_SHA256;
  const candidateHash = await sha256Hex(password);
  if (candidateHash !== storedHash) {
    return { ok: false, error: 'Incorrect passcode. Please try again.' };
  }
  const randomBytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(randomBytes);
  }
  const suffix = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { ok: true, token: `static-${suffix}` };
}

export async function verifyPasscode(
  password: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  if (backendMode !== 'static') {
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        backendMode = 'express';
        const data = await res.json();
        if (!res.ok || !data.token) {
          return {
            ok: false,
            error: data.error || 'Incorrect passcode. Please try again.',
          };
        }
        return { ok: true, token: data.token as string };
      }
      backendMode = 'static';
    } catch {
      backendMode = 'static';
    }
  }
  return verifyPasscodeStatic(password);
}

export async function logoutWorkspace(token: string): Promise<void> {
  if (backendMode === 'express') {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore
    }
  }
}

export async function changePasscode(
  token: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  if (backendMode === 'express') {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to update passcode.' };
    }
    return { ok: true };
  }

  const verified = await verifyPasscodeStatic(currentPassword);
  if (!verified.ok) {
    return { ok: false, error: 'Current passcode is incorrect.' };
  }
  const trimmed = newPassword.trim();
  if (trimmed.length < 4) {
    return { ok: false, error: 'New passcode must be at least 4 characters.' };
  }
  const nextHash = await sha256Hex(trimmed);
  localStorage.setItem(LS_PASSCODE_HASH, nextHash);
  return { ok: true };
}

export async function loadWorkspace(token: string): Promise<{
  unauthorized?: boolean;
  cards: TemplateCard[];
  profile: SharedBorrowerProfile;
}> {
  if (backendMode === 'express') {
    const [tplRes, profRes] = await Promise.all([
      fetch('/api/templates', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch('/api/profile', {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (tplRes.status === 401 || profRes.status === 401) {
      return { unauthorized: true, cards: [], profile: DEFAULT_SHARED_PROFILE };
    }

    const cards = tplRes.ok ? ((await tplRes.json()).cards as TemplateCard[]) : [];
    const profile = profRes.ok
      ? ({ ...DEFAULT_SHARED_PROFILE, ...(await profRes.json()).profile } as SharedBorrowerProfile)
      : DEFAULT_SHARED_PROFILE;
    return { cards, profile };
  }

  const cards = readStaticCards();
  let profile = DEFAULT_SHARED_PROFILE;
  try {
    const raw = localStorage.getItem(LS_PROFILE_KEY);
    if (raw) {
      profile = { ...DEFAULT_SHARED_PROFILE, ...(JSON.parse(raw) as Partial<SharedBorrowerProfile>) };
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
  if (backendMode === 'express') {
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
  if (backendMode === 'express') {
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
  if (backendMode === 'express') {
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
  if (backendMode === 'express') {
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
  if (backendMode === 'express') {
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
