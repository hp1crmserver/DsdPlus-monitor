import { useMemo, useState } from 'react';
import {
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  KNOWN_FILES,
  type DSDSystem,
  type FreqEntry,
  type KnownFileName,
  type P25Entry,
  type ParsedEntry,
  type SimpleEntry,
  type SiteEntry,
} from '../types/dsdplus.ts';

interface DatabaseViewProps {
  systems: DSDSystem[];
  activeSystems: DSDSystem[];
  onOpenAddEntry: (fileName: KnownFileName) => void;
  onOpenEditEntry: (sys: DSDSystem, fileName: KnownFileName, idx: number) => void;
  onDeleteEntry: (sys: DSDSystem, fileName: KnownFileName, idx: number) => void;
  onSaveFileAll: (fileName: KnownFileName) => Promise<void>;
  onReloadFileAll: (fileName: KnownFileName) => Promise<void>;
  onReadRawFile: (sys: DSDSystem, fileName: string) => Promise<string | null>;
  onSaveRawFile: (sys: DSDSystem, fileName: string, content: string) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

type DbSubTab = KnownFileName | 'raw';

const SUB_TAB_LABELS: { id: DbSubTab; label: string }[] = [
  { id: 'DSDPlus.radios', label: 'Radios' },
  { id: 'DSDPlus.groups', label: 'Grupos' },
  { id: 'DSDPlus.networks', label: 'Redes' },
  { id: 'DSDPlus.frequencies', label: 'Frecuencias' },
  { id: 'DSDPlus.P25data', label: 'P25' },
  { id: 'DSDPlus.siteLoader', label: 'Sites' },
  { id: 'raw', label: 'Editor Raw' },
];

export function DatabaseView({
  systems,
  activeSystems,
  onOpenAddEntry,
  onOpenEditEntry,
  onDeleteEntry,
  onSaveFileAll,
  onReloadFileAll,
  onReadRawFile,
  onSaveRawFile,
  onNotify,
}: DatabaseViewProps) {
  const [subTab, setSubTab] = useState<DbSubTab>('DSDPlus.radios');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const localSystems = useMemo(
    () => systems.filter((s) => s.source === 'local'),
    [systems]
  );
  const [rawSysId, setRawSysId] = useState<string>(localSystems[0]?.id || '');
  const [rawFilename, setRawFilename] = useState<string>('DSDPlus.bat');
  const [rawContent, setRawContent] = useState<string>('');
  const [rawLoaded, setRawLoaded] = useState<boolean>(false);
  const [rawStatus, setRawStatus] = useState<string>('');

  const rows = useMemo(() => {
    if (subTab === 'raw') return [];
    const out: { sys: DSDSystem; entry: ParsedEntry }[] = [];
    const q = searchQuery.trim().toLowerCase();

    for (const sys of activeSystems) {
      const fileData = sys.files[subTab];
      if (!fileData) continue;
      const reversed = [...fileData.parsed].reverse().filter((e) => !e.isComment);
      for (const entry of reversed) {
        if (q) {
          const hay = `${sys.name} ${entry.raw}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        out.push({ sys, entry });
      }
    }
    return out;
  }, [activeSystems, subTab, searchQuery]);

  const isDirty =
    subTab !== 'raw' && activeSystems.some((s) => Boolean(s.files[subTab]?.dirty));
  const hasLocalActive = activeSystems.some((s) => s.source === 'local');

  async function handleRawLoad() {
    const sys = localSystems.find((s) => s.id === rawSysId) || localSystems[0];
    if (!sys) {
      onNotify('Conecta una carpeta local para usar el editor raw', 'warning');
      return;
    }
    const txt = await onReadRawFile(sys, rawFilename.trim());
    if (txt === null) {
      setRawContent('');
      setRawLoaded(true);
      setRawStatus(`Archivo "${rawFilename}" no encontrado (puedes crearlo al guardar)`);
    } else {
      setRawContent(txt);
      setRawLoaded(true);
      setRawStatus(`Cargado (${txt.length} bytes)`);
    }
  }

  async function handleRawSave() {
    const sys = localSystems.find((s) => s.id === rawSysId) || localSystems[0];
    if (!sys || !rawFilename.trim()) return;
    await onSaveRawFile(sys, rawFilename.trim(), rawContent);
    setRawStatus('Guardado en disco con backup .bak');
  }

  function handleRawDownload() {
    const blob = new Blob([rawContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = rawFilename.trim() || 'archivo.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 rounded-xl p-1.5">
        {SUB_TAB_LABELS.map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setSearchQuery('');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {subTab === 'raw' ? (
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={rawSysId || localSystems[0]?.id || ''}
              onChange={(e) => setRawSysId(e.target.value)}
              className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              {localSystems.length === 0 ? (
                <option value="">Sin carpetas locales</option>
              ) : (
                localSystems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))
              )}
            </select>

            <input
              type="text"
              value={rawFilename}
              onChange={(e) => setRawFilename(e.target.value)}
              placeholder="DSDPlus.bat"
              className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 min-w-[200px]"
            />

            <button
              type="button"
              onClick={handleRawLoad}
              disabled={localSystems.length === 0}
              className="px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8] disabled:opacity-40"
            >
              Cargar
            </button>

            <button
              type="button"
              onClick={handleRawSave}
              disabled={!rawLoaded || localSystems.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-xs disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar</span>
            </button>

            <button
              type="button"
              onClick={handleRawDownload}
              disabled={!rawLoaded}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8] disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar</span>
            </button>
          </div>

          {rawStatus && (
            <div className="text-xs text-cyan-700 dark:text-[#22d3ee]">{rawStatus}</div>
          )}

          <textarea
            value={rawContent}
            onChange={(e) => setRawContent(e.target.value)}
            placeholder="Selecciona una carpeta local, escribe el nombre del archivo (ej. DSDPlus.bat, DSDPlus.radios) y pulsa Cargar..."
            className="w-full min-h-[420px] bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-800 rounded-lg p-4 font-mono text-xs text-slate-900 dark:text-slate-200 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
          />
        </div>
      ) : (
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar ID, alias o sistema..."
                  className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    aria-label="Limpiar búsqueda"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 px-2">
                {rows.length} entradas
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenAddEntry(subTab)}
                disabled={!hasLocalActive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8] disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Añadir</span>
              </button>
              <button
                type="button"
                onClick={() => onSaveFileAll(subTab)}
                disabled={!isDirty}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-xs disabled:opacity-40"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Guardar cambios</span>
              </button>
              <button
                type="button"
                onClick={() => onReloadFileAll(subTab)}
                disabled={!hasLocalActive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8] disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Recargar</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[580px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 dark:bg-[#0b1220] text-slate-500 dark:text-slate-400 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-700">
                {subTab === 'DSDPlus.frequencies' ? (
                  <tr>
                    <th className="py-3 px-4 font-semibold">Sistema</th>
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">Sitio</th>
                    <th className="py-3 px-4 font-semibold">LCN</th>
                    <th className="py-3 px-4 font-semibold">Frecuencia</th>
                    <th className="py-3 px-4 font-semibold">Extra</th>
                    <th className="py-3 px-4 font-semibold text-right">Acciones</th>
                  </tr>
                ) : subTab === 'DSDPlus.P25data' ? (
                  <tr>
                    <th className="py-3 px-4 font-semibold">Sistema</th>
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">Sitio</th>
                    <th className="py-3 px-4 font-semibold">RFSS</th>
                    <th className="py-3 px-4 font-semibold">SysID</th>
                    <th className="py-3 px-4 font-semibold">NAC</th>
                    <th className="py-3 px-4 font-semibold">WACN</th>
                    <th className="py-3 px-4 font-semibold text-right">Acciones</th>
                  </tr>
                ) : subTab === 'DSDPlus.siteLoader' ? (
                  <tr>
                    <th className="py-3 px-4 font-semibold">Sistema</th>
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">Sitio</th>
                    <th className="py-3 px-4 font-semibold">Protocolo</th>
                    <th className="py-3 px-4 font-semibold">Site ID</th>
                    <th className="py-3 px-4 font-semibold">Frecuencias</th>
                    <th className="py-3 px-4 font-semibold text-right">Acciones</th>
                  </tr>
                ) : (
                  <tr>
                    <th className="py-3 px-4 font-semibold">Sistema</th>
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">
                      {subTab === 'DSDPlus.radios'
                        ? 'RID'
                        : subTab === 'DSDPlus.groups'
                        ? 'TGID'
                        : 'ID de Red'}
                    </th>
                    <th className="py-3 px-4 font-semibold">Alias / Nombre</th>
                    <th className="py-3 px-4 font-semibold text-right">Acciones</th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      Sin datos en {KNOWN_FILES.includes(subTab) ? subTab : ''}. Conecta una
                      carpeta DSDPlus o añade una entrada.
                    </td>
                  </tr>
                ) : (
                  rows.map(({ sys, entry }) => {
                    const isLocal = sys.source === 'local';
                    if (subTab === 'DSDPlus.frequencies') {
                      const fe = entry as FreqEntry;
                      return (
                        <tr key={`${sys.id}-${fe.idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/35">
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200">
                              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sys.color }} />
                              {sys.name}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-400 dark:text-slate-500">{fe.idx + 1}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-800 dark:text-slate-200">{fe.site}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">{fe.lcn}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-sky-700 dark:text-[#38bdf8]">{fe.freq}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400">{fe.extra}</td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {isLocal && (
                              <span className="inline-flex gap-1">
                                <button type="button" onClick={() => onOpenEditEntry(sys, subTab, fe.idx)} className="p-1.5 rounded text-slate-400 hover:text-sky-600 dark:hover:text-[#38bdf8] hover:bg-slate-100 dark:hover:bg-slate-800">
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button type="button" onClick={() => onDeleteEntry(sys, subTab, fe.idx)} className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-[#f87171] hover:bg-slate-100 dark:hover:bg-slate-800">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    }
                    if (subTab === 'DSDPlus.P25data') {
                      const pe = entry as P25Entry;
                      return (
                        <tr key={`${sys.id}-${pe.idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/35">
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200">
                              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sys.color }} />
                              {sys.name}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-400 dark:text-slate-500">{pe.idx + 1}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-800 dark:text-slate-200">{pe.site}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">{pe.rfss}</td>
                          <td className="py-2.5 px-4 font-mono text-sky-700 dark:text-[#38bdf8]">{pe.sysid}</td>
                          <td className="py-2.5 px-4 font-mono text-amber-600 dark:text-[#fbbf24]">{pe.nac}</td>
                          <td className="py-2.5 px-4 font-mono text-violet-700 dark:text-[#a78bfa]">{pe.wacn}</td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {isLocal && (
                              <span className="inline-flex gap-1">
                                <button type="button" onClick={() => onOpenEditEntry(sys, subTab, pe.idx)} className="p-1.5 rounded text-slate-400 hover:text-sky-600 dark:hover:text-[#38bdf8] hover:bg-slate-100 dark:hover:bg-slate-800">
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button type="button" onClick={() => onDeleteEntry(sys, subTab, pe.idx)} className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-[#f87171] hover:bg-slate-100 dark:hover:bg-slate-800">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    }
                    if (subTab === 'DSDPlus.siteLoader') {
                      const se = entry as SiteEntry;
                      return (
                        <tr key={`${sys.id}-${se.idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/35">
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200">
                              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sys.color }} />
                              {sys.name}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-400 dark:text-slate-500">{se.idx + 1}</td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">{se.siteName}</td>
                          <td className="py-2.5 px-4 font-mono text-violet-700 dark:text-[#a78bfa]">{se.protocol || '—'}</td>
                          <td className="py-2.5 px-4 font-mono text-sky-700 dark:text-[#38bdf8]">{se.site}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">{(se.freqs || []).join(' · ')}</td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {isLocal && (
                              <span className="inline-flex gap-1">
                                <button type="button" onClick={() => onOpenEditEntry(sys, subTab, se.idx)} className="p-1.5 rounded text-slate-400 hover:text-sky-600 dark:hover:text-[#38bdf8] hover:bg-slate-100 dark:hover:bg-slate-800">
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button type="button" onClick={() => onDeleteEntry(sys, subTab, se.idx)} className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-[#f87171] hover:bg-slate-100 dark:hover:bg-slate-800">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    }
                    const simple = entry as SimpleEntry;
                    return (
                      <tr key={`${sys.id}-${simple.idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/35">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sys.color }} />
                            {sys.name}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-400 dark:text-slate-500">{simple.idx + 1}</td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-sky-700 dark:text-[#38bdf8]">{simple.id}</td>
                        <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200">
                          {simple.alias || <span className="text-slate-400 dark:text-slate-500 italic">Sin alias</span>}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {isLocal && (
                            <span className="inline-flex gap-1">
                              <button type="button" onClick={() => onOpenEditEntry(sys, subTab, simple.idx)} className="p-1.5 rounded text-slate-400 hover:text-sky-600 dark:hover:text-[#38bdf8] hover:bg-slate-100 dark:hover:bg-slate-800">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button type="button" onClick={() => onDeleteEntry(sys, subTab, simple.idx)} className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-[#f87171] hover:bg-slate-100 dark:hover:bg-slate-800">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
