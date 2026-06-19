import { MongoClient, Db, Collection } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { CONFIG } from './config.js';

export interface Session {
  id: string;
  chatId: string;
  currentText: string;
  currentImagePrompt: string;
  currentImageBase64: string; // Store base64 data of current image
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  status: 'pending' | 'approved' | 'posted';
  createdAt: Date;
  sourceName?: string;
  sourceUrl?: string;
  sourcePubDate?: string;
  hookType?: string | undefined;
  ctaType?: string | undefined;
}

let client: MongoClient | null = null;
let db: Db | null = null;
let collection: Collection<any> | null = null;
let isFallbackMode = false;
const fallbackFilePath = path.join(CONFIG.TEMP_DIR, 'db.json');

// Ensure temp directory exists
if (!fs.existsSync(CONFIG.TEMP_DIR)) {
  fs.mkdirSync(CONFIG.TEMP_DIR, { recursive: true });
}

export async function connectDb(): Promise<void> {
  try {
    console.log(`[DB] Connecting to MongoDB at ${CONFIG.MONGO_URI}...`);
    client = new MongoClient(CONFIG.MONGO_URI, { connectTimeoutMS: 5000 });
    await client.connect();
    db = client.db();
    collection = db.collection('draft_sessions');
    console.log('[DB] MongoDB connected successfully.');
  } catch (error) {
    console.warn('[DB] Could not connect to MongoDB. Error:', (error as Error).message);
    console.warn(`[DB] Falling back to file-based database at ${fallbackFilePath}`);
    isFallbackMode = true;
    if (!fs.existsSync(fallbackFilePath)) {
      fs.writeFileSync(fallbackFilePath, JSON.stringify([]));
    }
  }
}

// Utility to generate a random ID
function generateId(): string {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

// Helper to read fallback file
function readFallback(): Session[] {
  try {
    if (!fs.existsSync(fallbackFilePath)) {
      fs.writeFileSync(fallbackFilePath, JSON.stringify([]));
      return [];
    }
    const data = fs.readFileSync(fallbackFilePath, 'utf8');
    return JSON.parse(data);
  } catch (e) {
    console.error('[DB Fallback] Error reading JSON DB file:', e);
    return [];
  }
}

// Helper to write fallback file
function writeFallback(sessions: Session[]): void {
  try {
    fs.writeFileSync(fallbackFilePath, JSON.stringify(sessions, null, 2));
  } catch (e) {
    console.error('[DB Fallback] Error writing JSON DB file:', e);
  }
}

export async function createSession(
  chatId: string,
  text: string,
  imagePrompt: string,
  imageBase64: string,
  sourceName?: string,
  sourceUrl?: string,
  sourcePubDate?: string,
  hookType?: string,
  ctaType?: string
): Promise<Session> {
  const newSession: Session = {
    id: generateId(),
    chatId: chatId.toString(),
    currentText: text,
    currentImagePrompt: imagePrompt,
    currentImageBase64: imageBase64,
    history: [],
    status: 'pending',
    createdAt: new Date(),
  };

  if (sourceName) newSession.sourceName = sourceName;
  if (sourceUrl) newSession.sourceUrl = sourceUrl;
  if (sourcePubDate) newSession.sourcePubDate = sourcePubDate;
  if (hookType) newSession.hookType = hookType;
  if (ctaType) newSession.ctaType = ctaType;

  // Close any existing pending sessions for this chat first
  await closeSession(chatId);

  if (isFallbackMode || !collection) {
    const sessions = readFallback();
    sessions.push(newSession);
    writeFallback(sessions);
  } else {
    await collection.insertOne({ ...newSession });
  }

  console.log(`[DB] Created new draft session: ${newSession.id} for chatId: ${chatId}`);
  return newSession;
}

export async function getSession(sessionId: string): Promise<Session | null> {
  if (isFallbackMode || !collection) {
    const sessions = readFallback();
    const session = sessions.find((s) => s.id === sessionId);
    return session || null;
  } else {
    const session = await collection.findOne({ id: sessionId });
    return session ? (session as unknown as Session) : null;
  }
}

export async function getActiveSession(chatId: string): Promise<Session | null> {
  const chatStr = chatId.toString();
  if (isFallbackMode || !collection) {
    const sessions = readFallback();
    const session = sessions.find((s) => s.chatId === chatStr && s.status === 'pending');
    return session || null;
  } else {
    const session = await collection.findOne({ chatId: chatStr, status: 'pending' });
    return session ? (session as unknown as Session) : null;
  }
}

export async function updateSession(sessionId: string, updates: Partial<Session>): Promise<void> {
  if (isFallbackMode || !collection) {
    const sessions = readFallback();
    const index = sessions.findIndex((s) => s.id === sessionId);
    if (index !== -1) {
      sessions[index] = { ...sessions[index]!, ...updates } as Session;
      writeFallback(sessions);
    }
  } else {
    await collection.updateOne({ id: sessionId }, { $set: updates });
  }
  console.log(`[DB] Updated session: ${sessionId}`);
}

export async function closeSession(chatId: string): Promise<void> {
  const chatStr = chatId.toString();
  if (isFallbackMode || !collection) {
    const sessions = readFallback();
    const updated = sessions.map((s) => {
      if (s.chatId === chatStr && s.status === 'pending') {
        return { ...s, status: 'posted' as const };
      }
      return s;
    });
    writeFallback(updated);
  } else {
    await collection.updateMany({ chatId: chatStr, status: 'pending' }, { $set: { status: 'posted' } });
  }
}

export async function getSessions(): Promise<Session[]> {
  if (isFallbackMode || !collection) {
    const sessions = readFallback();
    return sessions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } else {
    const sessions = await collection.find({}).sort({ createdAt: -1 }).toArray();
    return sessions as unknown as Session[];
  }
}

