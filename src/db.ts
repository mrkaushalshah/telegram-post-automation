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

export interface QueueItem {
  id: string;
  topic: string;
  sourceName?: string;
  sourceUrl?: string;
  status: 'queued' | 'processing' | 'published' | 'failed';
  createdAt: Date;
  publishedAt?: Date;
  postUrl?: string;
  errorMessage?: string;
}

let client: MongoClient | null = null;
let db: Db | null = null;
let collection: Collection<any> | null = null;
let collectionQueue: Collection<any> | null = null;
let isFallbackMode = false;
const fallbackFilePath = path.join(CONFIG.TEMP_DIR, 'db.json');
const queueFallbackFilePath = path.join(CONFIG.TEMP_DIR, 'queue.json');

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
    collectionQueue = db.collection('topic_queue');
    console.log('[DB] MongoDB connected successfully.');
  } catch (error) {
    console.warn('[DB] Could not connect to MongoDB. Error:', (error as Error).message);
    console.warn(`[DB] Falling back to file-based database at ${fallbackFilePath}`);
    isFallbackMode = true;
    if (!fs.existsSync(fallbackFilePath)) {
      fs.writeFileSync(fallbackFilePath, JSON.stringify([]));
    }
    if (!fs.existsSync(queueFallbackFilePath)) {
      fs.writeFileSync(queueFallbackFilePath, JSON.stringify([]));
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

// Helper to read fallback queue
function readQueueFallback(): QueueItem[] {
  try {
    if (!fs.existsSync(queueFallbackFilePath)) {
      fs.writeFileSync(queueFallbackFilePath, JSON.stringify([]));
      return [];
    }
    const data = fs.readFileSync(queueFallbackFilePath, 'utf8');
    return JSON.parse(data);
  } catch (e) {
    console.error('[DB Queue Fallback] Error reading JSON queue file:', e);
    return [];
  }
}

// Helper to write fallback queue
function writeQueueFallback(queue: QueueItem[]): void {
  try {
    fs.writeFileSync(queueFallbackFilePath, JSON.stringify(queue, null, 2));
  } catch (e) {
    console.error('[DB Queue Fallback] Error writing JSON queue file:', e);
  }
}

export async function getQueue(): Promise<QueueItem[]> {
  if (isFallbackMode || !collectionQueue) {
    const queue = readQueueFallback();
    return queue.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } else {
    const queue = await collectionQueue.find({}).sort({ createdAt: 1 }).toArray();
    return queue as unknown as QueueItem[];
  }
}

export async function addToQueue(topic: string, sourceName?: string, sourceUrl?: string): Promise<QueueItem> {
  const newItem: QueueItem = {
    id: generateId(),
    topic,
    status: 'queued',
    createdAt: new Date()
  };
  if (sourceName) newItem.sourceName = sourceName;
  if (sourceUrl) newItem.sourceUrl = sourceUrl;

  if (isFallbackMode || !collectionQueue) {
    const queue = readQueueFallback();
    queue.push(newItem);
    writeQueueFallback(queue);
  } else {
    await collectionQueue.insertOne({ ...newItem });
  }
  console.log(`[DB] Added to queue: ${newItem.id} - ${topic.slice(0, 40)}`);
  return newItem;
}

export async function removeFromQueue(itemId: string): Promise<void> {
  if (isFallbackMode || !collectionQueue) {
    const queue = readQueueFallback();
    const updated = queue.filter(item => item.id !== itemId);
    writeQueueFallback(updated);
  } else {
    await collectionQueue.deleteOne({ id: itemId });
  }
  console.log(`[DB] Removed from queue: ${itemId}`);
}

export async function updateQueueItem(itemId: string, updates: Partial<QueueItem>): Promise<void> {
  if (isFallbackMode || !collectionQueue) {
    const queue = readQueueFallback();
    const index = queue.findIndex(item => item.id === itemId);
    if (index !== -1) {
      queue[index] = { ...queue[index]!, ...updates } as QueueItem;
      writeQueueFallback(queue);
    }
  } else {
    await collectionQueue.updateOne({ id: itemId }, { $set: updates });
  }
  console.log(`[DB] Updated queue item: ${itemId}`);
}

export async function getNextQueuedItem(): Promise<QueueItem | null> {
  if (isFallbackMode || !collectionQueue) {
    const queue = readQueueFallback();
    const queuedItems = queue.filter(item => item.status === 'queued')
                             .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return queuedItems[0] || null;
  } else {
    const item = await collectionQueue.findOne({ status: 'queued' }, { sort: { createdAt: 1 } });
    return item ? (item as unknown as QueueItem) : null;
  }
}

