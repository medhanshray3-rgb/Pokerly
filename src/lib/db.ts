import Dexie from 'dexie';
import type { Table } from 'dexie';
import type { Session } from './types';
import { normalizeSession } from './session';

class PokerDB extends Dexie {
  sessions!: Table<Session, string>;
  constructor() {
    super('poker-sessions');
    this.version(1).stores({
      sessions: 'id, status, createdAt',
    });
  }
}

export const db = new PokerDB();

export async function saveSession(session: Session): Promise<void> {
  await db.sessions.put(session);
}

export async function loadSession(id: string): Promise<Session | undefined> {
  const s = await db.sessions.get(id);
  return s ? normalizeSession(s) : undefined;
}

export async function listSessions(): Promise<Session[]> {
  const list = await db.sessions.orderBy('createdAt').reverse().toArray();
  return list.map(normalizeSession);
}

export async function deleteSession(id: string): Promise<void> {
  await db.sessions.delete(id);
}

export async function exportSession(id: string): Promise<string> {
  const s = await loadSession(id);
  return JSON.stringify(s, null, 2);
}