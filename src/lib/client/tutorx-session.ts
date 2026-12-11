/**
 * Browser-local Tutor X session persistence.
 * Directory handles are structured-cloneable in IndexedDB on supported browsers.
 * No remote database or server connection is used.
 */
export type TutorXLocalSession = {
 handle: unknown;
 folder: string;
 activePath: string;
 openTabs: string[];
 collapsedFolders: string[];
 sideTab: "files" | "changes" | "history";
 mobileTab: "files" | "editor" | "agent";
 rightTab: "editor" | "agent" | "browser" | "terminal";
 autoSave: boolean;
 files: Array<{path:string;content:string;size:number}>;
 operations: unknown[];
 messages: unknown[];
 steps: unknown[];
 sources: unknown[];
 task: string;
 activeTaskId: string;
 testResults: unknown[];
 updatedAt: number;
};
const DATABASE = "tutorx-local-session";
const STORE = "workspace";
const KEY = "active";

function openDatabase(): Promise<IDBDatabase> {
 if (typeof indexedDB === "undefined") return Promise.reject(new Error("This browser does not support local workspace persistence."));
 return new Promise((resolve,reject) => {
  const request = indexedDB.open(DATABASE,1);
  request.onupgradeneeded = () => {
   const db = request.result;
   if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("Could not open the local Tutor X session store."));
  request.onblocked = () => reject(new Error("The local Tutor X session store is busy in another tab."));
 });
}

export function isTutorXDirectoryHandle(value: unknown): value is {
 kind: "directory";
 name: string;
 entries: () => AsyncIterable<unknown>;
 getDirectoryHandle: (name:string,options?:{create?:boolean}) => Promise<unknown>;
 queryPermission?: (descriptor:{mode:"readwrite"}) => Promise<PermissionState>;
 requestPermission?: (descriptor:{mode:"readwrite"}) => Promise<PermissionState>;
} {
 if (!value || typeof value !== "object") return false;
 const handle = value as {kind?:unknown;name?:unknown;entries?:unknown;getDirectoryHandle?:unknown};
 return handle.kind === "directory" && typeof handle.name === "string" && typeof handle.entries === "function" && typeof handle.getDirectoryHandle === "function";
}

export async function loadTutorXSession(): Promise<TutorXLocalSession|null> {
 const db = await openDatabase();
 try {
  return await new Promise((resolve,reject) => {
   const transaction = db.transaction(STORE,"readonly");
   const request = transaction.objectStore(STORE).get(KEY);
   request.onsuccess = () => resolve((request.result as TutorXLocalSession|undefined) ?? null);
   request.onerror = () => reject(request.error ?? new Error("Could not restore the local Tutor X session."));
   transaction.onabort = () => reject(transaction.error ?? new Error("Could not restore the local Tutor X session."));
  });
 } finally { db.close(); }
}

export async function saveTutorXSession(session: TutorXLocalSession): Promise<void> {
 const db = await openDatabase();
 try {
  await new Promise<void>((resolve,reject) => {
   const transaction = db.transaction(STORE,"readwrite");
   transaction.objectStore(STORE).put({...session,updatedAt:Date.now()},KEY);
   transaction.oncomplete = () => resolve();
   transaction.onerror = () => reject(transaction.error ?? new Error("Could not save the local Tutor X session."));
   transaction.onabort = () => reject(transaction.error ?? new Error("Could not save the local Tutor X session."));
  });
 } finally { db.close(); }
}