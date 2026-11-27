import {
  KNOWN_FILES,
  type DSDFileData,
  type DSDSystem,
  type EventFileInfo,
  type FileStatInfo,
  type KnownFileName,
} from '../types/dsdplus.ts';
import { parseByType, parseChannelActivity } from './dsdParser.ts';

interface PermissionHandle extends FileSystemDirectoryHandle {
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export interface PersistedLocalSystemPref {
  id: string;
  name: string;
  color: string;
  handle: FileSystemDirectoryHandle;
  eventMode: string;
  active: boolean;
  relayToRemoteNodeId?: string | null;
}

const DB_NAME = 'dsdplus-dashboard-v2';
const STORE = 'systems';
const STORE_PREF = 'prefs';

function openDB(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(STORE_PREF)) db.createObjectStore(STORE_PREF);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function saveLocalSystemsPrefs(
  systems: DSDSystem[],
  activeIds: Set<string>
): Promise<void> {
  try {
    const localOnly = systems.filter((s) => s.source === 'local' && s.dirHandle);
    const db = await openDB();
    const tx = db.transaction(STORE, 'readwrite');
    const list: PersistedLocalSystemPref[] = localOnly.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      handle: s.dirHandle as FileSystemDirectoryHandle,
      eventMode: s.eventMode,
      active: activeIds.has(s.id),
      relayToRemoteNodeId: s.relayToRemoteNodeId ?? null,
    }));
    tx.objectStore(STORE).put(list, 'systems');
    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // IndexedDB unavailable in private contexts
  }
}

export async function loadLocalSystemsPrefs(): Promise<PersistedLocalSystemPref[]> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get('systems');
    const list = await new Promise<PersistedLocalSystemPref[] | undefined>((res) => {
      req.onsuccess = () => res(req.result as PersistedLocalSystemPref[] | undefined);
      req.onerror = () => res(undefined);
    });
    if (!Array.isArray(list)) return [];
    const granted: PersistedLocalSystemPref[] = [];
    for (const entry of list) {
      try {
        const h = entry.handle as PermissionHandle;
        const perm = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }) : 'denied';
        if (perm === 'granted') {
          granted.push(entry);
        }
      } catch {
        // Skip handles that cannot be queried
      }
    }
    return granted;
  } catch {
    return [];
  }
}

export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export async function pickLocalDirectory(): Promise<FileSystemDirectoryHandle> {
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
  const handle = (await picker({ mode: 'readwrite' })) as PermissionHandle;
  if (handle.queryPermission && handle.requestPermission) {
    let perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      perm = await handle.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') {
      throw new Error('Se requieren permisos de lectura y escritura para la carpeta DSDPlus.');
    }
  }
  return handle;
}

export async function refreshFileCache(sys: DSDSystem): Promise<void> {
  sys.fileCache = {};
  sys.resolvedNames = {};
  if (!sys.dirHandle) return;
  try {
    const entries = (sys.dirHandle as unknown as {
      values: () => AsyncIterable<FileSystemHandle>;
    }).values();
    for await (const entry of entries) {
      if (entry.kind === 'file') {
        sys.fileCache[entry.name.toLowerCase()] = entry.name;
      }
    }
  } catch {
    // Directory iteration error
  }
}

export async function resolveFileName(
  sys: DSDSystem,
  logicalName: string
): Promise<string | null> {
  if (!sys.dirHandle) return null;
  if (sys.resolvedNames[logicalName]) return sys.resolvedNames[logicalName];
  try {
    await sys.dirHandle.getFileHandle(logicalName);
    sys.resolvedNames[logicalName] = logicalName;
    return logicalName;
  } catch {
    // Check cache case-insensitively
  }
  const lower = logicalName.toLowerCase();
  if (sys.fileCache[lower]) {
    sys.resolvedNames[logicalName] = sys.fileCache[lower];
    return sys.fileCache[lower];
  }
  const dotIdx = logicalName.lastIndexOf('.');
  if (dotIdx > 0) {
    const base = logicalName.slice(0, dotIdx);
    const ext = logicalName.slice(dotIdx + 1);
    const variants = [
      `${base}.${ext.toUpperCase()}`,
      `${base}.${ext.charAt(0).toUpperCase()}${ext.slice(1).toLowerCase()}`,
      `${base.toLowerCase()}.${ext.toLowerCase()}`,
      `${base.toUpperCase()}.${ext.toUpperCase()}`,
    ];
    for (const v of variants) {
      const match = sys.fileCache[v.toLowerCase()];
      if (match) {
        sys.resolvedNames[logicalName] = match;
        return match;
      }
    }
  }
  return null;
}

export async function readFileText(sys: DSDSystem, logicalName: string): Promise<string | null> {
  if (!sys.dirHandle) return null;
  try {
    const actualName = await resolveFileName(sys, logicalName);
    if (!actualName) return null;
    const fh = await sys.dirHandle.getFileHandle(actualName);
    const f = await fh.getFile();
    return await f.text();
  } catch {
    return null;
  }
}

export async function writeFileText(
  sys: DSDSystem,
  logicalName: string,
  content: string
): Promise<void> {
  if (!sys.dirHandle) throw new Error('Sin carpeta local conectada');
  const existing = await resolveFileName(sys, logicalName);
  const actualName = existing || logicalName;
  const fh = await sys.dirHandle.getFileHandle(actualName, { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
  await refreshFileCache(sys);
  sys.resolvedNames[logicalName] = actualName;
}

export async function backupFile(sys: DSDSystem, logicalName: string): Promise<boolean> {
  const content = await readFileText(sys, logicalName);
  if (content === null || content.length === 0) return false;
  const actual = sys.resolvedNames[logicalName] || logicalName;
  await writeFileText(sys, `${actual}.bak`, content);
  return true;
}

export async function getFileStats(
  sys: DSDSystem,
  logicalName: string
): Promise<FileStatInfo | null> {
  if (!sys.dirHandle) return null;
  try {
    const actual = await resolveFileName(sys, logicalName);
    if (!actual) return null;
    const fh = await sys.dirHandle.getFileHandle(actual);
    const f = await fh.getFile();
    return { lastModified: f.lastModified, size: f.size, name: actual };
  } catch {
    return null;
  }
}

function isEventFile(name: string): boolean {
  return /\.event$/i.test(name) && !/\.bak$/i.test(name);
}

export async function discoverEventFiles(sys: DSDSystem): Promise<EventFileInfo[]> {
  if (!sys.dirHandle) return [];
  const found: EventFileInfo[] = [];
  try {
    const entries = (sys.dirHandle as unknown as {
      values: () => AsyncIterable<FileSystemHandle>;
    }).values();
    for await (const entry of entries) {
      if (entry.kind === 'file' && isEventFile(entry.name)) {
        try {
          const f = await (entry as FileSystemFileHandle).getFile();
          found.push({
            name: entry.name,
            size: f.size,
            sizeKB: (f.size / 1024).toFixed(2),
            lastModifiedMs: f.lastModified,
          });
        } catch {
          found.push({
            name: entry.name,
            size: -1,
            sizeKB: '?',
            lastModifiedMs: 0,
          });
        }
      }
    }
  } catch {
    // ignore
  }
  found.sort((a, b) => b.lastModifiedMs - a.lastModifiedMs);
  sys.eventFiles = found;
  return found;
}

export function pickActiveEventFile(sys: DSDSystem): string | null {
  const files = sys.eventFiles;
  if (!files.length) {
    sys.activeEventFile = null;
    return null;
  }
  if (sys.eventMode === '__auto__') {
    const sorted = [...files].sort((a, b) => b.lastModifiedMs - a.lastModifiedMs);
    sys.activeEventFile = sorted[0].name;
    return sorted[0].name;
  }
  const wanted = sys.eventMode.toLowerCase();
  const match = files.find((f) => f.name.toLowerCase() === wanted);
  if (match) {
    sys.activeEventFile = match.name;
    return match.name;
  }
  const sorted = [...files].sort((a, b) => b.lastModifiedMs - a.lastModifiedMs);
  sys.activeEventFile = sorted[0]?.name || null;
  return sys.activeEventFile;
}

export async function readEventLogTail(
  sys: DSDSystem,
  maxBytes = 500000
): Promise<string | null> {
  if (!sys.dirHandle || !sys.activeEventFile) return null;
  try {
    const fh = await sys.dirHandle.getFileHandle(sys.activeEventFile);
    const f = await fh.getFile();
    if (f.size <= maxBytes) return await f.text();
    const blob = f.slice(f.size - maxBytes, f.size);
    let text = await blob.text();
    const firstNL = text.indexOf('\n');
    if (firstNL >= 0) text = text.slice(firstNL + 1);
    return text;
  } catch {
    return null;
  }
}

export async function loadFileIntoSystem(
  sys: DSDSystem,
  name: KnownFileName
): Promise<DSDFileData> {
  const text = await readFileText(sys, name);
  const exists = text !== null;
  const le: '\r\n' | '\n' = (text || '').includes('\r\n') ? '\r\n' : '\n';
  const lines = text !== null ? text.split(/\r?\n/) : [];
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const fileData: DSDFileData = {
    lines: [...lines],
    originalLines: [...lines],
    lineEnding: le,
    exists,
    dirty: false,
    parsed: parseByType(name, lines),
  };
  sys.files[name] = fileData;
  return fileData;
}

export async function loadAllLocalSystemFiles(sys: DSDSystem): Promise<void> {
  await Promise.all(KNOWN_FILES.map((n) => loadFileIntoSystem(sys, n)));
  const stats: Record<string, FileStatInfo | null> = {};
  for (const name of KNOWN_FILES) {
    stats[name] = await getFileStats(sys, name);
  }
  if (sys.activeEventFile) {
    stats['__event__'] = await getFileStats(sys, sys.activeEventFile);
  }
  sys.fileStats = stats;

  const logText = await readEventLogTail(sys);
  if (logText !== null) {
    const lines = logText.split(/\r?\n/).filter((l) => l.trim());
    sys.rawLogLines = lines.slice(-1500);
    sys.parsedTransmissions = sys.rawLogLines.map((line, idx) =>
      parseChannelActivity(line, idx)
    );
  }
}
