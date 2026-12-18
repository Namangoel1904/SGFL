import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  buildAutoFieldsFromBlanks,
  fillDocxTemplate,
  scanDocxBlanks,
} from './src/lib/docxEngine.ts';
import {
  DEFAULT_SHARED_PROFILE,
  INITIAL_TEMPLATE_CARDS,
} from './src/lib/templateSchemas.ts';
import type { SharedBorrowerProfile, TemplateCard, TemplateField } from './src/lib/types.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DOCX_DIR = path.join(DATA_DIR, 'docx');
const TEMPLATES_JSON = path.join(DATA_DIR, 'templates.json');
const PROFILE_JSON = path.join(DATA_DIR, 'profile.json');
const AUTH_JSON = path.join(DATA_DIR, 'auth.json');
const SEED_DIR = path.resolve(process.cwd(), 'public', 'templates');

interface AuthRecord {
  salt: string;
  hash: string;
  updatedAt: string;
}

// Ephemeral in-memory session tokens (every fresh page load requires password entry)
const activeTokens = new Set<string>();

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPasswordHash(password: string, record: AuthRecord): boolean {
  const derived = crypto.scryptSync(password, record.salt, 64);
  const stored = Buffer.from(record.hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

async function ensureStorage(): Promise<void> {
  await fs.mkdir(DOCX_DIR, { recursive: true });

  // Initialize auth hash if missing
  try {
    await fs.access(AUTH_JSON);
  } catch {
    const initialPass =
      process.env.APP_PASSWORD && process.env.APP_PASSWORD.trim().length > 0
        ? process.env.APP_PASSWORD.trim()
        : 'SGFL2026';
    const { salt, hash } = hashPassword(initialPass);
    const record: AuthRecord = {
      salt,
      hash,
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(AUTH_JSON, JSON.stringify(record, null, 2), 'utf-8');
  }

  // Initialize or upgrade 12 templates metadata & seed docx files
  let existingCards: TemplateCard[] | null = null;
  try {
    const raw = await fs.readFile(TEMPLATES_JSON, 'utf-8');
    existingCards = JSON.parse(raw) as TemplateCard[];
  } catch {
    existingCards = null;
  }

  if (!existingCards || !Array.isArray(existingCards) || existingCards.length !== 12) {
    const seeded: TemplateCard[] = [];
    for (const card of INITIAL_TEMPLATE_CARDS) {
      if (card.status === 'ready' && card.fileName) {
        const srcPath = path.join(SEED_DIR, card.fileName);
        const destPath = path.join(DOCX_DIR, `${card.id}.docx`);
        try {
          await fs.copyFile(srcPath, destPath);
          seeded.push({ ...card, updatedAt: new Date().toISOString() });
        } catch {
          seeded.push({ ...card, status: 'empty', fields: [] });
        }
      } else {
        seeded.push(card);
      }
    }
    await fs.writeFile(TEMPLATES_JSON, JSON.stringify(seeded, null, 2), 'utf-8');
  } else {
    let changed = false;
    const upgraded: TemplateCard[] = [];
    for (const existing of existingCards) {
      const builtIn = INITIAL_TEMPLATE_CARDS.find((c) => c.id === existing.id);
      const needsUpgrade =
        builtIn &&
        builtIn.status === 'ready' &&
        (existing.status === 'empty' ||
          existing.fileName === 'card-01-renewal-sanction-letter.docx' ||
          existing.fileName === 'card-02-kyc-disbursement-request.docx');

      if (needsUpgrade && builtIn && builtIn.fileName) {
        const srcPath = path.join(SEED_DIR, builtIn.fileName);
        const destPath = path.join(DOCX_DIR, `${builtIn.id}.docx`);
        try {
          await fs.copyFile(srcPath, destPath);
          upgraded.push({ ...builtIn, updatedAt: new Date().toISOString() });
          changed = true;
          continue;
        } catch {
          // keep existing if seed missing
        }
      }
      upgraded.push(existing);
    }
    if (changed) {
      await fs.writeFile(TEMPLATES_JSON, JSON.stringify(upgraded, null, 2), 'utf-8');
    }
  }

  // Initialize or upgrade shared profile
  try {
    const rawProfile = await fs.readFile(PROFILE_JSON, 'utf-8');
    const parsedProfile = JSON.parse(rawProfile) as Partial<SharedBorrowerProfile>;
    const mergedProfile: SharedBorrowerProfile = {
      ...DEFAULT_SHARED_PROFILE,
      ...parsedProfile,
    };
    await fs.writeFile(PROFILE_JSON, JSON.stringify(mergedProfile, null, 2), 'utf-8');
  } catch {
    await fs.writeFile(
      PROFILE_JSON,
      JSON.stringify(DEFAULT_SHARED_PROFILE, null, 2),
      'utf-8'
    );
  }
}

async function readTemplates(): Promise<TemplateCard[]> {
  const raw = await fs.readFile(TEMPLATES_JSON, 'utf-8');
  return JSON.parse(raw) as TemplateCard[];
}

async function writeTemplates(cards: TemplateCard[]): Promise<void> {
  await fs.writeFile(TEMPLATES_JSON, JSON.stringify(cards, null, 2), 'utf-8');
}

async function readAuthRecord(): Promise<AuthRecord> {
  const raw = await fs.readFile(AUTH_JSON, 'utf-8');
  return JSON.parse(raw) as AuthRecord;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || !activeTokens.has(token)) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

function sanitizeCardId(id: string): string | null {
  return /^card-(?:0[1-9]|1[0-2])$/.test(id) ? id : null;
}

async function startServer() {
  await ensureStorage();

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Auth routes
  app.get('/api/auth/status', (_req, res) => {
    const envPass = (process.env.APP_PASSWORD || '').trim();
    res.json({
      canChangeInApp: !envPass,
      managedBy: envPass ? 'env' : 'server',
      envConfigured: Boolean(envPass),
    });
  });

  app.post('/api/auth/verify', async (req, res) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (!password) {
        res.status(400).json({ error: 'Password is required' });
        return;
      }

      const envPass = (process.env.APP_PASSWORD || '').trim();
      if (envPass) {
        const a = crypto.createHash('sha256').update(password).digest();
        const b = crypto.createHash('sha256').update(envPass).digest();
        if (!crypto.timingSafeEqual(a, b)) {
          res.status(401).json({ error: 'Incorrect passcode. Please try again.' });
          return;
        }
      } else {
        const record = await readAuthRecord();
        if (!verifyPasswordHash(password, record)) {
          res.status(401).json({ error: 'Incorrect passcode. Please try again.' });
          return;
        }
      }

      const token = crypto.randomBytes(32).toString('hex');
      activeTokens.add(token);
      res.json({
        token,
        canChangeInApp: !envPass,
        managedBy: envPass ? 'env' : 'server',
        envConfigured: Boolean(envPass),
      });
    } catch {
      res.status(500).json({ error: 'Failed to verify passcode' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) activeTokens.delete(token);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, async (req, res) => {
    try {
      const envPass = (process.env.APP_PASSWORD || '').trim();
      if (envPass) {
        res.status(400).json({
          error:
            'Passcode is controlled by the APP_PASSWORD environment variable. Update it in Settings/Secrets.',
        });
        return;
      }

      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

      if (newPassword.length < 4) {
        res.status(400).json({ error: 'New passcode must be at least 4 characters.' });
        return;
      }

      const record = await readAuthRecord();
      if (!verifyPasswordHash(currentPassword, record)) {
        res.status(401).json({ error: 'Current passcode is incorrect.' });
        return;
      }

      const { salt, hash } = hashPassword(newPassword);
      const updated: AuthRecord = {
        salt,
        hash,
        updatedAt: new Date().toISOString(),
      };
      await fs.writeFile(AUTH_JSON, JSON.stringify(updated, null, 2), 'utf-8');
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to update passcode' });
    }
  });

  // Template cards routes
  app.get('/api/templates', requireAuth, async (_req, res) => {
    try {
      const cards = await readTemplates();
      res.json({ cards });
    } catch {
      res.status(500).json({ error: 'Failed to load templates' });
    }
  });

  app.get('/api/templates/:id/docx', requireAuth, async (req, res) => {
    try {
      const cardId = sanitizeCardId(String(req.params.id));
      if (!cardId) {
        res.status(400).json({ error: 'Invalid template slot ID' });
        return;
      }
      const docxPath = path.join(DOCX_DIR, `${cardId}.docx`);
      const buf = await fs.readFile(docxPath);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(buf);
    } catch {
      res.status(404).json({ error: 'Template document not found' });
    }
  });

  app.post('/api/templates/:id/upload', requireAuth, async (req, res) => {
    try {
      const cardId = sanitizeCardId(String(req.params.id));
      if (!cardId) {
        res.status(400).json({ error: 'Invalid template slot ID' });
        return;
      }
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
      const fileName =
        typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : `${cardId}.docx`;
      if (!base64Data) {
        res.status(400).json({ error: 'Missing .docx file payload' });
        return;
      }

      const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buffer = Buffer.from(rawBase64, 'base64');

      // Validate ZIP / DOCX magic bytes (PK\x03\x04)
      if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        res.status(400).json({ error: 'Uploaded file is not a valid .docx document.' });
        return;
      }

      const detected = await scanDocxBlanks(buffer);
      const autoFields = buildAutoFieldsFromBlanks(detected);

      const docxPath = path.join(DOCX_DIR, `${cardId}.docx`);
      await fs.writeFile(docxPath, buffer);

      const cards = await readTemplates();
      const idx = cards.findIndex((c) => c.id === cardId);
      if (idx === -1) {
        res.status(404).json({ error: 'Template slot not found' });
        return;
      }

      const cleanTitle =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : fileName.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim();

      const updatedCard: TemplateCard = {
        ...cards[idx],
        title: cleanTitle || cards[idx].title,
        category:
          typeof req.body?.category === 'string' && req.body.category.trim()
            ? req.body.category.trim()
            : cards[idx].category === 'Awaiting .docx'
              ? 'Custom Draft'
              : cards[idx].category,
        description:
          typeof req.body?.description === 'string' && req.body.description.trim()
            ? req.body.description.trim()
            : `${autoFields.length} mapped input field${autoFields.length === 1 ? '' : 's'} detected from ${detected.length} blank${detected.length === 1 ? '' : 's'}.`,
        status: 'ready',
        fileName,
        fields: autoFields,
        updatedAt: new Date().toISOString(),
      };

      cards[idx] = updatedCard;
      await writeTemplates(cards);

      res.json({
        card: updatedCard,
        detectedBlanksCount: detected.length,
      });
    } catch (err) {
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Failed to parse uploaded .docx template' });
    }
  });

  app.put('/api/templates/:id/fields', requireAuth, async (req, res) => {
    try {
      const cardId = sanitizeCardId(String(req.params.id));
      if (!cardId) {
        res.status(400).json({ error: 'Invalid template slot ID' });
        return;
      }
      const cards = await readTemplates();
      const idx = cards.findIndex((c) => c.id === cardId);
      if (idx === -1) {
        res.status(404).json({ error: 'Template slot not found' });
        return;
      }

      const incomingFields = Array.isArray(req.body?.fields)
        ? (req.body.fields as TemplateField[])
        : cards[idx].fields;
      const title =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : cards[idx].title;
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim()
          : cards[idx].category;
      const description =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? req.body.description.trim()
          : cards[idx].description;

      cards[idx] = {
        ...cards[idx],
        title,
        category,
        description,
        fields: incomingFields,
        updatedAt: new Date().toISOString(),
      };
      await writeTemplates(cards);
      res.json({ card: cards[idx] });
    } catch {
      res.status(500).json({ error: 'Failed to update template mapping' });
    }
  });

  app.delete('/api/templates/:id', requireAuth, async (req, res) => {
    try {
      const cardId = sanitizeCardId(String(req.params.id));
      if (!cardId) {
        res.status(400).json({ error: 'Invalid template slot ID' });
        return;
      }
      const cards = await readTemplates();
      const idx = cards.findIndex((c) => c.id === cardId);
      if (idx === -1) {
        res.status(404).json({ error: 'Template slot not found' });
        return;
      }

      const docxPath = path.join(DOCX_DIR, `${cardId}.docx`);
      const initial = INITIAL_TEMPLATE_CARDS.find((c) => c.id === cardId);

      if (initial && initial.status === 'ready' && initial.fileName) {
        const srcPath = path.join(SEED_DIR, initial.fileName);
        await fs.copyFile(srcPath, docxPath);
        cards[idx] = {
          ...initial,
          updatedAt: new Date().toISOString(),
        };
      } else {
        await fs.rm(docxPath, { force: true });
        cards[idx] = {
          slotNumber: cards[idx].slotNumber,
          id: cardId,
          title: `Draft Template ${String(cards[idx].slotNumber).padStart(2, '0')}`,
          category: 'Awaiting .docx',
          description: 'Upload a pre-drafted .docx template to auto-detect and map blanks.',
          status: 'empty',
          fields: [],
          updatedAt: new Date().toISOString(),
        };
      }
      await writeTemplates(cards);
      res.json({ card: cards[idx] });
    } catch {
      res.status(500).json({ error: 'Failed to reset template slot' });
    }
  });

  app.post('/api/templates/:id/fill', requireAuth, async (req, res) => {
    try {
      const cardId = sanitizeCardId(String(req.params.id));
      if (!cardId) {
        res.status(400).json({ error: 'Invalid template slot ID' });
        return;
      }
      const cards = await readTemplates();
      const card = cards.find((c) => c.id === cardId);
      if (!card || card.status !== 'ready') {
        res.status(404).json({ error: 'Template is not configured yet' });
        return;
      }
      const values =
        req.body?.values && typeof req.body.values === 'object'
          ? (req.body.values as Record<string, string>)
          : {};
      const docxPath = path.join(DOCX_DIR, `${cardId}.docx`);
      const buf = await fs.readFile(docxPath);
      const filledBytes = await fillDocxTemplate(buf, card.fields, values);

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${card.id}-filled.docx"`
      );
      res.send(Buffer.from(filledBytes));
    } catch {
      res.status(500).json({ error: 'Failed to generate filled .docx' });
    }
  });

  // Shared Borrower Profile routes
  app.get('/api/profile', requireAuth, async (_req, res) => {
    try {
      const raw = await fs.readFile(PROFILE_JSON, 'utf-8');
      res.json({ profile: JSON.parse(raw) as SharedBorrowerProfile });
    } catch {
      res.json({ profile: DEFAULT_SHARED_PROFILE });
    }
  });

  app.put('/api/profile', requireAuth, async (req, res) => {
    try {
      const incoming = req.body?.profile;
      if (!incoming || typeof incoming !== 'object') {
        res.status(400).json({ error: 'Invalid profile payload' });
        return;
      }
      const merged: SharedBorrowerProfile = {
        ...DEFAULT_SHARED_PROFILE,
        ...incoming,
      };
      await fs.writeFile(PROFILE_JSON, JSON.stringify(merged, null, 2), 'utf-8');
      res.json({ profile: merged });
    } catch {
      res.status(500).json({ error: 'Failed to save shared profile' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DraftFlow Studio listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failure:', err);
  process.exit(1);
});
