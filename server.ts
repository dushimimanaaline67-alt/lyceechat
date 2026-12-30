import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { promisify } from 'util';
import express from 'express';
import { Server } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { isSupabaseConfigured } from './src/lib/supabaseAdmin.ts';
import { createSqlRouter } from './src/server/sqlRoutes.ts';
import { createSupabaseRouter } from './src/server/supabaseRoutes.ts';
import {
  LYCEE_COMBINATIONS,
  type AppNotification,
  type ChatMessage,
  type Mailbox,
  type NotificationType,
  type PostAudio,
  type PostComment,
  type PostItem,
  type PostMediaItem,
  type PostPoll,
  type StoryItem,
  type UserProfile,
} from './src/types.ts';

const scryptAsync = promisify(crypto.scrypt);
const PORT = Number(process.env.PORT || 3000);
const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'lruh-db.json');

function getFirebaseAdminAuth() {
  return adminAuth;
}

function sanitizeStickerId(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return /^stk_[a-z0-9_]{1,32}$/.test(trimmed) ? trimmed : null;
}

const authAttempts = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, max = 12, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count += 1;
  return true;
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function sanitizeCombination(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  return (LYCEE_COMBINATIONS as readonly string[]).includes(trimmed) ? trimmed : '';
}

function sanitizeAge(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 10 || num > 99) return null;
  return Math.round(num);
}

interface AccountRecord {
  userId: string;
  email: string;
  username: string;
  passwordHash: string;
  salt: string;
  provider: 'password' | 'google' | 'google_local';
}

interface SessionRecord {
  token: string;
  userId: string;
  createdAt: number;
}

interface DatabaseSchema {
  accounts: AccountRecord[];
  sessions: Record<string, SessionRecord>;
  users: Record<string, UserProfile>;
  stories: StoryItem[];
  posts: PostItem[];
  notes: Record<string, string>;
  mailboxes: Record<string, Mailbox>;
}

function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

async function hashPasswordAsync(
  password: string,
  existingSalt?: string
): Promise<{ hash: string; salt: string }> {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return { hash: derived.toString('hex'), salt };
}

async function verifyPasswordAsync(
  password: string,
  hash: string,
  salt: string
): Promise<boolean> {
  if (!password || !hash || !salt) return false;
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const stored = Buffer.from(hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function createInitialDb(): DatabaseSchema {
  const { hash, salt } = hashPassword('12345');
  const now = Date.now();
  return {
    accounts: [
      {
        userId: 'lycee_de_ruhango',
        email: '11',
        username: 'lycee_de_ruhango',
        passwordHash: hash,
        salt,
        provider: 'password',
      },
    ],
    sessions: {},
    users: {
      lycee_de_ruhango: {
        id: 'lycee_de_ruhango',
        name: 'Lycée de Ruhango',
        username: 'lycee_de_ruhango',
        verified: true,
        avatar: '/src/assets/images/lycee_avatar_1798283253012.jpg',
        coverPhoto: '/src/assets/images/campus_banner_1798283255009.jpg',
        bio: 'Official verified account of Lycée de Ruhango. Excellence, Discipline & Innovation.',
        age: null,
        combination: '',
        followers: [],
        following: [],
        lastActive: now,
        provider: 'password',
      },
    },
    stories: [
      {
        id: 's_welcome_lycee',
        userId: 'lycee_de_ruhango',
        mediaType: 'image',
        src: '/src/assets/images/campus_banner_1798283255009.jpg',
        caption: 'Welcome to lruh chat — real-time messaging for our campus community.',
        createdAt: now,
        seenBy: [],
        likedBy: [],
      },
    ],
    posts: [
      {
        id: 'p_welcome_lycee',
        userId: 'lycee_de_ruhango',
        location: 'Ruhango, Rwanda',
        media: [
          {
            type: 'image',
            src: '/src/assets/images/campus_banner_1798283255009.jpg',
          },
        ],
        audio: null,
        poll: {
          question: 'Which lruh chat feature are you trying first?',
          options: [
            { text: 'Real-Time Chat', votes: 0 },
            { text: 'Audio Posts & Stories', votes: 0 },
          ],
          votedBy: {},
        },
        reactions: {},
        reposts: 0,
        repostedFrom: null,
        pinned: true,
        caption:
          'Welcome to lruh chat! Message classmates in real time, share 24-hour stories, post photos with 20-second audio clips, and stay connected with @lycee_de_ruhango. #Ruhango #lruhchat #Ikirezi',
        likedBy: [],
        bookmarkedBy: [],
        createdAt: now,
        comments: [],
      },
    ],
    notes: {
      lycee_de_ruhango: 'Welcome to lruh chat!',
    },
    mailboxes: {
      lycee_de_ruhango: {
        chats: {},
        notifications: [],
      },
    },
  };
}

let db: DatabaseSchema = loadDb();

function loadDb(): DatabaseSchema {
  try {
    if (!fs.existsSync(DB_FILE)) {
      const fresh = createInitialDb();
      saveDbImmediate(fresh);
      return fresh;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const initial = createInitialDb();
    return {
      accounts: parsed.accounts?.length ? parsed.accounts : initial.accounts,
      sessions: parsed.sessions || {},
      users: { ...initial.users, ...(parsed.users || {}) },
      stories: parsed.stories || [],
      posts: parsed.posts || [],
      notes: parsed.notes || {},
      mailboxes: parsed.mailboxes || {},
    };
  } catch {
    return createInitialDb();
  }
}

let saveTimer: NodeJS.Timeout | null = null;
let saveInFlight = false;
let saveQueued = false;

function saveDbImmediate(target: DatabaseSchema = db): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(target), 'utf-8');
  } catch (err) {
    console.error('Failed to persist DB:', err);
  }
}

async function saveDbAsync(): Promise<void> {
  if (saveInFlight) {
    saveQueued = true;
    return;
  }
  saveInFlight = true;
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${DB_FILE}.tmp`;
    await fs.promises.writeFile(tmpFile, JSON.stringify(db), 'utf-8');
    await fs.promises.rename(tmpFile, DB_FILE);
  } catch (err) {
    console.error('Failed to persist DB:', err);
  } finally {
    saveInFlight = false;
    if (saveQueued) {
      saveQueued = false;
      void saveDbAsync();
    }
  }
}

function scheduleSave(): void {
  pruneExpired();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveDbAsync();
  }, 800);
}

function pruneExpired(): void {
  const now = Date.now();
  db.posts = db.posts.filter((p) => !p.createdAt || now - p.createdAt < TEN_DAYS_MS);
  db.stories = db.stories.filter((s) => !s.createdAt || now - s.createdAt < ONE_DAY_MS);
  for (const [tok, sess] of Object.entries(db.sessions)) {
    if (!sess || now - sess.createdAt > SESSION_TTL_MS) {
      delete db.sessions[tok];
    }
  }
}

function ensureMailbox(userId: string): Mailbox {
  if (!db.mailboxes[userId]) {
    db.mailboxes[userId] = { chats: {}, notifications: [] };
  }
  if (!db.mailboxes[userId].chats) db.mailboxes[userId].chats = {};
  if (!db.mailboxes[userId].notifications) db.mailboxes[userId].notifications = [];
  return db.mailboxes[userId];
}

function sanitizeText(input: unknown, maxLen = 2000): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function sanitizeMediaUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('data:video/') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('/src/assets/images/') ||
    trimmed.startsWith('https://lh3.googleusercontent.com/') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return null;
}

function isUserActive(userId: string, onlineSockets: Map<string, Set<string>>): boolean {
  const set = onlineSockets.get(userId);
  return !!set && set.size > 0;
}

function getOnlineUserIds(onlineSockets: Map<string, Set<string>>): string[] {
  const ids: string[] = [];
  for (const [uid, sockets] of onlineSockets.entries()) {
    if (sockets.size > 0) ids.push(uid);
  }
  return ids;
}

function createSession(userId: string): string {
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = { token, userId, createdAt: Date.now() };
  scheduleSave();
  return token;
}

function getAuthUserId(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  const session = db.sessions[token];
  if (!session || !db.users[session.userId]) return null;
  if (Date.now() - session.createdAt > SESSION_TTL_MS) {
    delete db.sessions[token];
    scheduleSave();
    return null;
  }
  return session.userId;
}

function addNotification(
  io: Server,
  targetUserId: string,
  type: NotificationType,
  actorId: string,
  text: string,
  refId: string | null = null
): void {
  if (!targetUserId || targetUserId === actorId || !db.users[targetUserId]) return;
  const box = ensureMailbox(targetUserId);
  const notif: AppNotification = {
    id: `n_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    type,
    actorId,
    text,
    refId,
    createdAt: Date.now(),
    read: false,
  };
  box.notifications.unshift(notif);
  if (box.notifications.length > 100) box.notifications = box.notifications.slice(0, 100);
  io.to(`user:${targetUserId}`).emit('notification:new', notif);
}

function buildStateForUser(userId: string, onlineSockets: Map<string, Set<string>>) {
  pruneExpired();
  const mailbox = ensureMailbox(userId);
  return {
    users: db.users,
    stories: db.stories,
    posts: db.posts,
    notes: db.notes,
    mailbox,
    onlineUserIds: getOnlineUserIds(onlineSockets),
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 22 * 1024 * 1024,
  });

  app.use(express.json({ limit: '22mb' }));
  app.use(
    '/api/sql',
    isSupabaseConfigured() ? createSupabaseRouter() : createSqlRouter()
  );

  const onlineSockets = new Map<string, Set<string>>();

  // Socket.io authentication and real-time events
  io.use((socket, next) => {
    const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    const session = db.sessions[token];
    if (!session || !db.users[session.userId]) {
      return next(new Error('Unauthorized'));
    }
    socket.data.userId = session.userId;
    next();
  });

  io.on('connection', (socket) => {
    const userId: string = socket.data.userId;
    socket.join(`user:${userId}`);

    let set = onlineSockets.get(userId);
    if (!set) {
      set = new Set();
      onlineSockets.set(userId, set);
    }
    set.add(socket.id);

    if (db.users[userId]) {
      db.users[userId].lastActive = Date.now();
    }
    io.emit('presence:update', {
      onlineUserIds: getOnlineUserIds(onlineSockets),
      userId,
      lastActive: Date.now(),
    });

    socket.on('typing:start', (payload: { peerId?: string }) => {
      const peerId = sanitizeText(payload?.peerId, 80);
      if (peerId && db.users[peerId]) {
        io.to(`user:${peerId}`).emit('typing:update', { fromUserId: userId, isTyping: true });
      }
    });

    socket.on('typing:stop', (payload: { peerId?: string }) => {
      const peerId = sanitizeText(payload?.peerId, 80);
      if (peerId && db.users[peerId]) {
        io.to(`user:${peerId}`).emit('typing:update', { fromUserId: userId, isTyping: false });
      }
    });

    socket.on('disconnect', () => {
      const currentSet = onlineSockets.get(userId);
      if (currentSet) {
        currentSet.delete(socket.id);
        if (currentSet.size === 0) {
          onlineSockets.delete(userId);
        }
      }
      if (db.users[userId]) {
        db.users[userId].lastActive = Date.now();
        scheduleSave();
      }
      io.emit('presence:update', {
        onlineUserIds: getOnlineUserIds(onlineSockets),
        userId,
        lastActive: Date.now(),
      });
    });
  });

  // --- AUTH ROUTES ---
  app.post('/api/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    const identifier = sanitizeText(req.body?.identifier, 120).toLowerCase();
    if (!checkRateLimit(`login:${ip}`, 15, 60_000) || (identifier && !checkRateLimit(`login-id:${identifier}`, 8, 60_000))) {
      return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute.' });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Please enter your email/username and password.' });
    }
    const account = db.accounts.find(
      (a) =>
        a.email.toLowerCase() === identifier ||
        a.username.toLowerCase() === identifier
    );
    if (!account || !(await verifyPasswordAsync(password, account.passwordHash, account.salt))) {
      return res.status(401).json({ error: 'Invalid email, username, or password.' });
    }
    authAttempts.delete(`login-id:${identifier}`);
    const user = db.users[account.userId];
    if (!user) return res.status(404).json({ error: 'Account profile not found.' });
    user.lastActive = Date.now();
    ensureMailbox(user.id);
    const token = createSession(user.id);
    scheduleSave();
    return res.json({
      token,
      user,
      state: buildStateForUser(user.id, onlineSockets),
    });
  });

  app.post('/api/auth/signup', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`signup:${ip}`, 10, 60_000)) {
      return res.status(429).json({ error: 'Too many sign-up attempts. Please wait a minute.' });
    }
    if (req.body?.website) {
      return res.status(400).json({ error: 'Invalid request.' });
    }
    const rawEmail = sanitizeText(req.body?.email, 120).toLowerCase();
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const rawName = sanitizeText(req.body?.name, 60);
    const rawUsername = sanitizeText(req.body?.username, 32)
      .replace(/[^a-zA-Z0-9_]/g, '')
      .toLowerCase();
    const age = sanitizeAge(req.body?.age);
    const combination = sanitizeCombination(req.body?.combination);
    const bio = sanitizeText(req.body?.bio, 240);

    if (!rawEmail) return res.status(400).json({ error: 'Email or phone/identifier is required.' });
    if (rawPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters for security.' });
    }
    const username = rawUsername || rawEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').toLowerCase() || 'member';
    const name = rawName || username;

    if (db.accounts.some((a) => a.email.toLowerCase() === rawEmail)) {
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }
    if (db.accounts.some((a) => a.username.toLowerCase() === username)) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }

    const userId = `u_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const { hash, salt } = await hashPasswordAsync(rawPassword);

    const newUser: UserProfile = {
      id: userId,
      name,
      username,
      verified: false,
      avatar: '',
      coverPhoto: null,
      bio: bio || (combination ? `Student in ${combination} at Lycée de Ruhango` : 'Member at Lycée de Ruhango'),
      age,
      combination,
      followers: [],
      following: [],
      lastActive: Date.now(),
      provider: 'password',
    };

    db.accounts.push({
      userId,
      email: rawEmail,
      username,
      passwordHash: hash,
      salt,
      provider: 'password',
    });
    db.users[userId] = newUser;
    ensureMailbox(userId);
    const token = createSession(userId);
    scheduleSave();

    io.emit('user:upsert', newUser);

    return res.status(201).json({
      token,
      user: newUser,
      state: buildStateForUser(userId, onlineSockets),
    });
  });

  app.post('/api/auth/google', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`google:${ip}`, 20, 60_000)) {
      return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute.' });
    }
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      return res.status(400).json({ error: 'Missing Google ID token.' });
    }
    try {
      const decoded = await getFirebaseAdminAuth().verifyIdToken(idToken);
      const email = (decoded.email || '').trim().toLowerCase();
      if (!email || !decoded.email_verified) {
        return res.status(401).json({ error: 'Please use a verified Google account.' });
      }
      let account = db.accounts.find((a) => a.email.toLowerCase() === email);
      let user: UserProfile;
      if (account && db.users[account.userId]) {
        user = db.users[account.userId];
        if (!user.avatar && decoded.picture && decoded.picture.startsWith('https://lh3.googleusercontent.com/')) {
          user.avatar = decoded.picture;
        }
      } else {
        const baseUsername = (decoded.name || email.split('@')[0] || 'student')
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_')
          .replace(/_+/g, '_')
          .replace(/^_|_$/g, '')
          .slice(0, 22) || 'student';
        let username = baseUsername;
        let suffix = 1;
        while (db.accounts.some((a) => a.username.toLowerCase() === username)) {
          suffix += 1;
          username = `${baseUsername.slice(0, 18)}_${suffix}`;
        }
        const safeUid = decoded.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
        const userId = `g_${safeUid || Date.now()}`;
        const safePhoto =
          decoded.picture && decoded.picture.startsWith('https://lh3.googleusercontent.com/')
            ? decoded.picture
            : '';
        user = {
          id: userId,
          name: sanitizeText(decoded.name || username, 60),
          username,
          verified: false,
          avatar: safePhoto,
          coverPhoto: null,
          bio: 'Member at Lycée de Ruhango',
          age: null,
          combination: '',
          followers: [],
          following: [],
          lastActive: Date.now(),
          provider: 'google',
        };
        account = {
          userId,
          email,
          username,
          passwordHash: '',
          salt: '',
          provider: 'google',
        };
        db.accounts.push(account);
        db.users[userId] = user;
        ensureMailbox(userId);
        io.emit('user:upsert', user);
      }
      user.lastActive = Date.now();
      const token = createSession(user.id);
      scheduleSave();
      return res.json({
        token,
        user,
        state: buildStateForUser(user.id, onlineSockets),
      });
    } catch (err) {
      console.error('Google token verification failed:', err);
      return res.status(401).json({ error: 'Invalid or expired Google sign-in token.' });
    }
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`reset:${ip}`, 8, 60_000)) {
      return res.status(429).json({ error: 'Too many reset requests. Please wait a minute.' });
    }
    const identifier = sanitizeText(req.body?.identifier, 120).toLowerCase();
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!identifier || newPassword.length < 6) {
      return res.status(400).json({ error: 'Provide your account identifier and a password (min 6 chars).' });
    }
    const account = db.accounts.find(
      (a) =>
        a.email.toLowerCase() === identifier ||
        a.username.toLowerCase() === identifier
    );
    if (!account || account.provider !== 'password') {
      return res.status(404).json({ error: 'Password account not found.' });
    }
    const { hash, salt } = await hashPasswordAsync(newPassword);
    account.passwordHash = hash;
    account.salt = salt;
    scheduleSave();
    return res.json({ ok: true });
  });

  app.post('/api/auth/change-password', async (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    const account = db.accounts.find((a) => a.userId === userId);
    if (!account || account.provider !== 'password') {
      return res.status(400).json({ error: 'Password change is unavailable for this account.' });
    }
    if (!(await verifyPasswordAsync(currentPassword, account.passwordHash, account.salt))) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    const { hash, salt } = await hashPasswordAsync(newPassword);
    account.passwordHash = hash;
    account.salt = salt;
    scheduleSave();
    return res.json({ ok: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const token = header.slice(7).trim();
      delete db.sessions[token];
      scheduleSave();
    }
    return res.json({ ok: true });
  });

  app.get('/api/state', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    return res.json({
      user: db.users[userId],
      state: buildStateForUser(userId, onlineSockets),
    });
  });

  // --- PROFILE & FOLLOW ---
  app.patch('/api/profile', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const user = db.users[userId];
    if (!user) return res.status(404).json({ error: 'User not found' });

    const name = req.body?.name !== undefined ? sanitizeText(req.body.name, 60) : user.name;
    const username = req.body?.username !== undefined
      ? sanitizeText(req.body.username, 32).replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()
      : user.username;
    const bio = req.body?.bio !== undefined ? sanitizeText(req.body.bio, 240) : user.bio;
    const avatar = req.body?.avatar !== undefined
      ? (req.body.avatar === null || req.body.avatar === '' ? '' : sanitizeMediaUrl(req.body.avatar))
      : user.avatar;
    const coverPhoto = req.body?.coverPhoto !== undefined
      ? (req.body.coverPhoto === null || req.body.coverPhoto === '' ? null : sanitizeMediaUrl(req.body.coverPhoto))
      : user.coverPhoto;

    if (name) user.name = name;
    if (username && username !== user.username) {
      const taken = db.accounts.some(
        (a) => a.userId !== userId && a.username.toLowerCase() === username
      );
      if (taken) return res.status(409).json({ error: 'That username is already taken.' });
      user.username = username;
      const acc = db.accounts.find((a) => a.userId === userId);
      if (acc) acc.username = username;
    }
    user.bio = bio;
    if (avatar !== null) user.avatar = avatar;
    if (coverPhoto !== undefined) user.coverPhoto = coverPhoto;
    if (req.body?.age !== undefined) user.age = sanitizeAge(req.body.age);
    if (req.body?.combination !== undefined) user.combination = sanitizeCombination(req.body.combination);
    user.lastActive = Date.now();

    scheduleSave();
    io.emit('user:upsert', user);
    return res.json({ user });
  });

  app.post('/api/users/:targetId/follow', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const targetId = req.params.targetId;
    if (targetId === userId || !db.users[targetId] || !db.users[userId]) {
      return res.status(400).json({ error: 'Invalid follow target' });
    }
    const me = db.users[userId];
    const target = db.users[targetId];
    const isFollowing = target.followers.includes(userId);
    if (isFollowing) {
      target.followers = target.followers.filter((id) => id !== userId);
      me.following = me.following.filter((id) => id !== targetId);
    } else {
      target.followers.push(userId);
      if (!me.following.includes(targetId)) me.following.push(targetId);
      addNotification(io, targetId, 'follow', userId, 'started following you.', userId);
    }
    scheduleSave();
    io.emit('user:upsert', me);
    io.emit('user:upsert', target);
    return res.json({ me, target, following: !isFollowing });
  });

  // --- NOTES ---
  app.put('/api/notes', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const text = sanitizeText(req.body?.text, 60);
    if (text) db.notes[userId] = text;
    else delete db.notes[userId];
    scheduleSave();
    io.emit('note:update', { userId, text });
    return res.json({ userId, text });
  });

  // --- MESSAGES ---
  app.post('/api/messages', (req, res) => {
    const senderId = getAuthUserId(req);
    if (!senderId) return res.status(401).json({ error: 'Unauthorized' });
    const receiverId = sanitizeText(req.body?.receiverId, 80);
    const text = sanitizeText(req.body?.text, 2000);
    const image = req.body?.image ? sanitizeMediaUrl(req.body.image) : null;
    const sticker = sanitizeStickerId(req.body?.sticker);
    const replyTo = req.body?.replyTo ? sanitizeText(req.body.replyTo, 180) : null;
    const isStoryReply = Boolean(req.body?.isStoryReply);

    if (!receiverId || !db.users[receiverId]) {
      return res.status(404).json({ error: 'Recipient not found.' });
    }
    if (!text && !image && !sticker) {
      return res.status(400).json({ error: 'Message text, photo, or sticker is required.' });
    }

    const now = Date.now();
    const msg: ChatMessage = {
      id: `m_${now}_${crypto.randomBytes(3).toString('hex')}`,
      sender: senderId,
      receiver: receiverId,
      text: isStoryReply ? `Story reply: ${text}` : text,
      image,
      sticker,
      replyTo,
      time: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: now,
      seen: isUserActive(receiverId, onlineSockets),
    };

    const senderBox = ensureMailbox(senderId);
    if (!senderBox.chats[receiverId]) senderBox.chats[receiverId] = { unread: 0, messages: [] };
    senderBox.chats[receiverId].messages.push(msg);

    if (receiverId !== senderId) {
      const receiverBox = ensureMailbox(receiverId);
      if (!receiverBox.chats[senderId]) receiverBox.chats[senderId] = { unread: 0, messages: [] };
      receiverBox.chats[senderId].messages.push(msg);
      receiverBox.chats[senderId].unread = (receiverBox.chats[senderId].unread || 0) + 1;

      addNotification(
        io,
        receiverId,
        isStoryReply ? 'story_reply' : 'message',
        senderId,
        isStoryReply
          ? `replied to your story: "${text}"`
          : sticker
            ? 'sent you a sticker.'
            : image
              ? 'sent you a photo.'
              : `sent you a message: "${text.slice(0, 80)}"`,
        senderId
      );
      io.to(`user:${receiverId}`).emit('message:new', {
        peerId: senderId,
        message: msg,
        unread: receiverBox.chats[senderId].unread,
      });
    }

    io.to(`user:${senderId}`).emit('message:new', {
      peerId: receiverId,
      message: msg,
      unread: senderBox.chats[receiverId].unread,
    });

    scheduleSave();
    return res.status(201).json({ message: msg });
  });

  app.post('/api/messages/:peerId/read', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const peerId = req.params.peerId;
    const box = ensureMailbox(userId);
    if (box.chats[peerId]) {
      box.chats[peerId].unread = 0;
      box.chats[peerId].messages.forEach((m) => {
        if (m.sender === peerId) m.seen = true;
      });
    }
    const peerBox = db.mailboxes[peerId];
    if (peerBox?.chats[userId]) {
      peerBox.chats[userId].messages.forEach((m) => {
        if (m.sender === peerId) m.seen = true;
      });
      io.to(`user:${peerId}`).emit('message:read', { byUserId: userId });
    }
    scheduleSave();
    return res.json({ ok: true });
  });

  app.delete('/api/messages/:peerId/:messageId', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const { peerId, messageId } = req.params;
    const box = ensureMailbox(userId);
    const thread = box.chats[peerId];
    const target = thread?.messages.find((m) => m.id === messageId);
    if (!target) return res.status(404).json({ error: 'Message not found.' });
    if (target.sender !== userId) {
      return res.status(403).json({ error: 'You can only delete your own messages.' });
    }
    thread.messages = thread.messages.filter((m) => m.id !== messageId);
    const peerBox = db.mailboxes[peerId];
    if (peerBox?.chats[userId]) {
      peerBox.chats[userId].messages = peerBox.chats[userId].messages.filter(
        (m) => m.id !== messageId
      );
      io.to(`user:${peerId}`).emit('message:deleted', { peerId: userId, messageId });
    }
    io.to(`user:${userId}`).emit('message:deleted', { peerId, messageId });
    scheduleSave();
    return res.json({ ok: true });
  });

  // --- NOTIFICATIONS ---
  app.post('/api/notifications/read-all', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const box = ensureMailbox(userId);
    box.notifications.forEach((n) => (n.read = true));
    scheduleSave();
    return res.json({ ok: true });
  });

  app.post('/api/notifications/:notifId/read', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const box = ensureMailbox(userId);
    const notif = box.notifications.find((n) => n.id === req.params.notifId);
    if (notif) notif.read = true;
    scheduleSave();
    return res.json({ ok: true });
  });

  // --- STORIES ---
  app.post('/api/stories', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const mediaType = req.body?.mediaType === 'video' ? 'video' : 'image';
    const src = sanitizeMediaUrl(req.body?.src);
    if (!src) return res.status(400).json({ error: 'Valid story media is required.' });
    const caption = sanitizeText(req.body?.caption, 180);
    const story: StoryItem = {
      id: `s_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId,
      mediaType,
      src,
      caption,
      createdAt: Date.now(),
      seenBy: [userId],
      likedBy: [],
    };
    db.stories.unshift(story);
    scheduleSave();
    io.emit('story:new', story);
    return res.status(201).json({ story });
  });

  app.post('/api/stories/:storyId/seen', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const story = db.stories.find((s) => s.id === req.params.storyId);
    if (!story) return res.status(404).json({ error: 'Story not found' });
    if (!story.seenBy.includes(userId)) {
      story.seenBy.push(userId);
      scheduleSave();
      io.emit('story:update', story);
    }
    return res.json({ story });
  });

  app.post('/api/stories/:storyId/like', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const story = db.stories.find((s) => s.id === req.params.storyId);
    if (!story) return res.status(404).json({ error: 'Story not found' });
    const hasLiked = story.likedBy.includes(userId);
    if (hasLiked) {
      story.likedBy = story.likedBy.filter((id) => id !== userId);
    } else {
      story.likedBy.push(userId);
      addNotification(io, story.userId, 'like', userId, 'liked your story.', story.id);
    }
    scheduleSave();
    io.emit('story:update', story);
    return res.json({ story });
  });

  app.patch('/api/stories/:storyId', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const story = db.stories.find((s) => s.id === req.params.storyId);
    if (!story) return res.status(404).json({ error: 'Story not found' });
    if (story.userId !== userId) return res.status(403).json({ error: 'Forbidden.' });
    story.caption = sanitizeText(req.body?.caption, 180);
    scheduleSave();
    io.emit('story:update', story);
    return res.json({ story });
  });

  app.delete('/api/stories/:storyId', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const story = db.stories.find((s) => s.id === req.params.storyId);
    if (!story) return res.status(404).json({ error: 'Story not found' });
    if (story.userId !== userId) return res.status(403).json({ error: 'Forbidden.' });
    db.stories = db.stories.filter((s) => s.id !== story.id);
    scheduleSave();
    io.emit('story:deleted', { storyId: story.id });
    return res.json({ ok: true });
  });

  // --- POSTS ---
  app.post('/api/posts', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const rawMedia = Array.isArray(req.body?.media) ? req.body.media : [];
    const media: PostMediaItem[] = rawMedia
      .slice(0, 6)
      .map((m: { type?: string; src?: string }) => {
        const src = sanitizeMediaUrl(m?.src);
        if (!src) return null;
        return { type: m?.type === 'video' ? 'video' : 'image', src } as PostMediaItem;
      })
      .filter((x: PostMediaItem | null): x is PostMediaItem => x !== null);

    if (!media.length) {
      return res.status(400).json({ error: 'Please select at least one photo or video.' });
    }
    const caption = sanitizeText(req.body?.caption, 1200);
    if (!caption) return res.status(400).json({ error: 'Caption is required.' });
    const location = sanitizeText(req.body?.location, 80) || 'Ruhango, Rwanda';

    let audio: PostAudio | null = null;
    if (req.body?.audio?.src) {
      const audioSrc = sanitizeMediaUrl(req.body.audio.src);
      if (audioSrc) {
        audio = {
          src: audioSrc,
          label: sanitizeText(req.body.audio.label, 80) || 'Original Audio',
          startSec: Math.max(0, Number(req.body.audio.startSec) || 0),
          durationSec: Math.min(20, Math.max(5, Number(req.body.audio.durationSec) || 20)),
        };
      }
    }

    let poll: PostPoll | null = null;
    if (req.body?.poll?.question && Array.isArray(req.body.poll.options)) {
      const q = sanitizeText(req.body.poll.question, 120);
      const opts = req.body.poll.options
        .slice(0, 2)
        .map((o: { text?: string }) => sanitizeText(o?.text, 60))
        .filter(Boolean);
      if (q && opts.length === 2) {
        poll = {
          question: q,
          options: opts.map((text: string) => ({ text, votes: 0 })),
          votedBy: {},
        };
      }
    }

    const post: PostItem = {
      id: `p_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId,
      location,
      media,
      audio,
      poll,
      reactions: {},
      reposts: 0,
      repostedFrom: null,
      pinned: false,
      caption,
      likedBy: [],
      bookmarkedBy: [],
      createdAt: Date.now(),
      comments: [],
    };
    db.posts.unshift(post);
    scheduleSave();
    io.emit('post:new', post);
    return res.status(201).json({ post });
  });

  app.patch('/api/posts/:postId', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    if (post.userId !== userId) return res.status(403).json({ error: 'Forbidden.' });

    const caption = sanitizeText(req.body?.caption, 1200);
    const location = sanitizeText(req.body?.location, 80);
    if (caption) post.caption = caption;
    if (location) post.location = location;

    if (req.body?.audio === null) {
      post.audio = null;
    } else if (req.body?.audio?.src) {
      const audioSrc = sanitizeMediaUrl(req.body.audio.src);
      if (audioSrc) {
        post.audio = {
          src: audioSrc,
          label: sanitizeText(req.body.audio.label, 80) || 'Original Audio',
          startSec: Math.max(0, Number(req.body.audio.startSec) || 0),
          durationSec: Math.min(20, Math.max(5, Number(req.body.audio.durationSec) || 20)),
        };
      }
    }

    scheduleSave();
    io.emit('post:update', post);
    return res.json({ post });
  });

  app.delete('/api/posts/:postId', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    if (post.userId !== userId) return res.status(403).json({ error: 'Forbidden.' });
    db.posts = db.posts.filter((p) => p.id !== post.id);
    scheduleSave();
    io.emit('post:deleted', { postId: post.id });
    return res.json({ ok: true });
  });

  app.post('/api/posts/:postId/pin', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    if (post.userId !== userId) return res.status(403).json({ error: 'Forbidden.' });
    const nextPin = !post.pinned;
    db.posts.forEach((p) => {
      if (p.userId === userId) {
        p.pinned = p.id === post.id ? nextPin : false;
        io.emit('post:update', p);
      }
    });
    scheduleSave();
    return res.json({ post });
  });

  app.post('/api/posts/:postId/like', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const hasLiked = post.likedBy.includes(userId);
    if (hasLiked) {
      post.likedBy = post.likedBy.filter((id) => id !== userId);
    } else {
      post.likedBy.push(userId);
      addNotification(io, post.userId, 'like', userId, 'liked your post.', post.id);
    }
    scheduleSave();
    io.emit('post:update', post);
    return res.json({ post });
  });

  app.post('/api/posts/:postId/bookmark', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const hasSaved = post.bookmarkedBy.includes(userId);
    if (hasSaved) post.bookmarkedBy = post.bookmarkedBy.filter((id) => id !== userId);
    else post.bookmarkedBy.push(userId);
    scheduleSave();
    io.emit('post:update', post);
    return res.json({ post });
  });

  app.post('/api/posts/:postId/react', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const emoji = sanitizeText(req.body?.emoji, 12);
    const allowed = ['❤️', '🔥', '😂', '👏', '🙏'];
    if (!allowed.includes(emoji)) return res.status(400).json({ error: 'Invalid reaction.' });
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    if (!post.reactions[emoji]) post.reactions[emoji] = [];
    const exists = post.reactions[emoji].includes(userId);
    if (exists) {
      post.reactions[emoji] = post.reactions[emoji].filter((id) => id !== userId);
    } else {
      post.reactions[emoji].push(userId);
      addNotification(io, post.userId, 'like', userId, `reacted ${emoji} to your post.`, post.id);
    }
    scheduleSave();
    io.emit('post:update', post);
    return res.json({ post });
  });

  app.post('/api/posts/:postId/comments', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const sticker = sanitizeStickerId(req.body?.sticker);
    const text = sanitizeText(req.body?.text, 500) || (sticker ? 'Sticker' : '');
    if (!text && !sticker) return res.status(400).json({ error: 'Comment cannot be empty.' });
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const user = db.users[userId];
    const comment: PostComment = {
      id: `c_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      userId,
      userName: user.name,
      userAvatar: user.avatar,
      text,
      sticker,
      createdAt: Date.now(),
    };
    post.comments.push(comment);
    addNotification(
      io,
      post.userId,
      'comment',
      userId,
      sticker ? 'sent a sticker on your post.' : `commented: "${text.slice(0, 60)}"`,
      post.id
    );
    scheduleSave();
    io.emit('post:update', post);
    return res.status(201).json({ post, comment });
  });

  app.post('/api/posts/:postId/vote', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const idx = Number(req.body?.optionIndex);
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post || !post.poll) return res.status(404).json({ error: 'Poll not found.' });
    if (post.poll.votedBy[userId] !== undefined) {
      return res.status(400).json({ error: 'You already voted on this poll.' });
    }
    if (idx !== 0 && idx !== 1) return res.status(400).json({ error: 'Invalid poll option.' });
    post.poll.votedBy[userId] = idx;
    post.poll.options[idx].votes += 1;
    scheduleSave();
    io.emit('post:update', post);
    return res.json({ post });
  });

  app.post('/api/posts/:postId/repost', (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const orig = db.posts.find((p) => p.id === req.params.postId);
    if (!orig) return res.status(404).json({ error: 'Post not found.' });
    const origUser = db.users[orig.userId];
    orig.reposts += 1;

    const repost: PostItem = {
      id: `p_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId,
      location: orig.location,
      media: [...orig.media],
      audio: orig.audio ? { ...orig.audio } : null,
      poll: null,
      reactions: {},
      reposts: 0,
      repostedFrom: { userId: orig.userId, username: origUser?.username || 'member' },
      pinned: false,
      caption: orig.caption,
      likedBy: [],
      bookmarkedBy: [],
      createdAt: Date.now(),
      comments: [],
    };
    db.posts.unshift(repost);
    addNotification(io, orig.userId, 'repost', userId, 'reposted your post.', orig.id);
    scheduleSave();
    io.emit('post:update', orig);
    io.emit('post:new', repost);
    return res.status(201).json({ post: repost });
  });

  // Frontend middleware / static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in preview */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`lruh chat server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
