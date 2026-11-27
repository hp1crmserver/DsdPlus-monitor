import { useMemo, useState } from 'react';
import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { DSDSystem } from '../types/dsdplus.ts';
import { buildAliasMaps, parseChannelActivity } from '../utils/dsdParser.ts';

interface EventLogViewProps {
  systems: DSDSystem[];
  activeSystems: DSDSystem[];
  onChangeSystemEventMode: (systemId: string, mode: string) => Promise<void>;
  onReloadLogs: () => Promise<void>;
  onClearSystemLogs: (systemId: string) => void;
}

export function EventLogView({
  systems,
  activeSystems,
  onChangeSystemEventMode,
  onReloadLogs,
  onClearSystemLogs,
}: EventLogViewProps) {
  const [selectedSysId, setSelectedSysId] = useState<string>('__all__');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autoScroll, setAutoScroll] = useState<boolean>(true);

  const targetSystems = useMemo(() => {
    if (selectedSysId === '__all__') return activeSystems;
    const found = systems.find((s) => s.id === selectedSysId);
    return found ? [found] : [];
  }, [selectedSysId, activeSystems, systems]);

  const selectedLocalSystem = useMemo(() => {
    if (selectedSysId === '__all__') return null;
    const s = systems.find((x) => x.id === selectedSysId);
    return s && s.source === 'local' ? s : null;
  }, [selectedSysId, systems]);

  const logEntries = useMemo(() => {
    const items: {
      sys: DSDSystem;
      line: string;
      idx: number;
      ts: number;
      tgId?: string;
      tgAlias?: string;
      ridId?: string;
      ridAlias?: string;
    }[] = [];

    const q = searchQuery.trim().toLowerCase();

    for (const sys of targetSystems) {
      const { tgMap, ridMap } = buildAliasMaps(sys.files);
      const lines = sys.rawLogLines;
      const start = Math.max(0, lines.length - 500);
      for (let i = start; i < lines.length; i++) {
        const line = lines[i];
        if (q && !line.toLowerCase().includes(q) && !sys.name.toLowerCase().includes(q)) {
          continue;
        }
        const parsed = parseChannelActivity(line, i);
        items.push({
          sys,
          line,
          idx: i,
          ts: parsed.timestampMs || i,
          tgId: parsed.talkgroup?.value,
          tgAlias:
            parsed.talkgroup?.alias ||
            (parsed.talkgroup ? tgMap.get(parsed.talkgroup.value) : undefined),
          ridId: parsed.radio?.value,
          ridAlias:
            parsed.radio?.alias ||
            (parsed.radio ? ridMap.get(parsed.radio.value) : undefined),
        });
      }
    }

    items.sort((a, b) => b.ts - a.ts || b.idx - a.idx);
    return items.slice(0, 500);
  }, [targetSystems, searchQuery]);

  function handleDownload() {
    const content = logEntries.map((e) => `[${e.sys.name}] ${e.line}`).join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dsdplus-events-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.log`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedSysId}
            onChange={(e) => setSelectedSysId(e.target.value)}
            aria-label="Filtrar por sistema"
            className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="__all__">Todos los sistemas activos</option>
            {systems.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.source === 'remote' ? 'Remoto' : 'Local'})
              </option>
            ))}
          </select>

          {selectedLocalSystem && (
            <select
              value={selectedLocalSystem.eventMode}
              onChange={(e) =>
                onChangeSystemEventMode(selectedLocalSystem.id, e.target.value)
              }
              aria-label="Archivo .event"
              className="bg-slate-50 dark:bg-[#0f172a] border border-sky-400 dark:border-[#38bdf8]/50 rounded-lg px-3 py-1.5 text-xs font-mono text-sky-700 dark:text-[#38bdf8]"
            >
              <option value="__auto__">
                Auto ({selectedLocalSystem.activeEventFile || 'sin archivo'})
              </option>
              {selectedLocalSystem.eventFiles.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name} ({f.sizeKB} KB)
                </option>
              ))}
            </select>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar en log..."
              className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 mr-1 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-sky-600 dark:accent-[#38bdf8]"
            />
            <span>Más reciente arriba</span>
          </label>

          <button
            type="button"
            onClick={onReloadLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Recargar</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            disabled={logEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Descargar</span>
          </button>

          <button
            type="button"
            onClick={() => onClearSystemLogs(selectedSysId)}
            disabled={logEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-red-600 dark:text-[#f87171] hover:border-red-300 dark:hover:border-[#f87171]/60 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Limpiar vista</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono bg-slate-50 dark:bg-[#0b1220]">
          <span>Mostrando {logEntries.length} líneas</span>
          <span>{autoScroll ? 'Orden: más reciente primero' : 'Vista filtrada'}</span>
        </div>

        <div className="max-h-[640px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-900 font-mono text-xs">
          {logEntries.length === 0 ? (
            <div className="p-10 text-center text-slate-500 dark:text-slate-400 font-sans text-sm">
              Sin eventos en los sistemas seleccionados.
            </div>
          ) : (
            (autoScroll ? logEntries : [...logEntries].reverse()).map((item, i) => (
              <div
                key={`${item.sys.id}-${item.idx}-${i}`}
                className="px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-900/70 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 leading-relaxed"
              >
                <span
                  className="inline-block w-2 h-2 rounded-full shrink-0 self-center"
                  style={{ backgroundColor: item.sys.color }}
                />
                <span className="text-slate-500 dark:text-slate-400 shrink-0 font-sans font-medium">
                  {item.sys.name}
                </span>
                <span className="text-slate-800 dark:text-slate-200 break-all">
                  {item.line}
                </span>
                {(item.tgAlias || item.ridAlias) && (
                  <span className="text-cyan-700 dark:text-[#22d3ee] font-sans text-[11px]">
                    {[
                      item.tgAlias ? `TG: ${item.tgAlias}` : '',
                      item.ridAlias ? `RID: ${item.ridAlias}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
