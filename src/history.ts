// Chat history, saved on this device (IndexedDB). Nothing here is sent anywhere.

export interface Img { mime: string; data: string } // data = base64
export interface StoredTurn { role: "user" | "assistant"; text: string; images?: Img[] }
export interface ChatMeta { id: string; owner: string; title: string; created: number; updated: number }
export interface Chat extends ChatMeta { turns: StoredTurn[] }

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("mind-history", 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("meta", { keyPath: "id" }).createIndex("owner", "owner");
      d.createObjectStore("turns", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });
const ask = <T>(r: IDBRequest<T>) =>
  new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/** Every function swallows storage errors (e.g. private browsing) so chat keeps working. */
export async function listChats(owner: string): Promise<ChatMeta[]> {
  try {
    const d = await db();
    const rows = await ask(d.transaction("meta").objectStore("meta").index("owner").getAll(owner));
    return (rows as ChatMeta[]).sort((a, b) => b.updated - a.updated);
  } catch { return []; }
}

export async function loadTurns(id: string): Promise<StoredTurn[]> {
  try {
    const d = await db();
    const row = await ask(d.transaction("turns").objectStore("turns").get(id));
    return (row as { turns: StoredTurn[] } | undefined)?.turns ?? [];
  } catch { return []; }
}

export async function saveChat(chat: Chat): Promise<void> {
  try {
    const d = await db();
    const tx = d.transaction(["meta", "turns"], "readwrite");
    const { turns, ...meta } = chat;
    tx.objectStore("meta").put(meta);
    tx.objectStore("turns").put({ id: chat.id, turns });
    await done(tx);
  } catch { /* history is a bonus; never break chatting */ }
}

export async function removeChat(id: string): Promise<void> {
  try {
    const d = await db();
    const tx = d.transaction(["meta", "turns"], "readwrite");
    tx.objectStore("meta").delete(id);
    tx.objectStore("turns").delete(id);
    await done(tx);
  } catch { /* ignore */ }
}

export async function removeAll(owner: string): Promise<void> {
  for (const c of await listChats(owner)) await removeChat(c.id);
}
