import { useEffect, useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import {
  BellPlus,
  ClipboardCopy,
  FolderOpen,
  Globe,
  Lock,
  Pause,
  Play,
  Radio,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AlertMatchType,
  DSDSystem,
  FilterType,
  ParsedTransmission,
} from '../types/dsdplus.ts';
import {
  buildAliasMaps,
  detectProtocolFromContext,
  enrichTransmission,
  findActiveTransmissionsForSystem,
  matchesFilter,
} from '../utils/dsdParser.ts';
import { ChartCanvas } from './ChartCanvas.tsx';

interface LiveMonitorViewProps {
  systems: DSDSystem[];
  activeSystems: DSDSystem[];
  filterType: FilterType;
  onChangeFilter: (f: FilterType) => void;
  unreadAlertsCount: number;
  isDark: boolean;
  watchlistKeys: Set<string>;
  onToggleWatch: (key: string) => void;
  onQuickCreateAlert: (input: {
    name: string;
    matchType: AlertMatchType;
    pattern: string;
    systemId: string;
  }) => void;
  demoActive: boolean;
  demoRunning: boolean;
  onStartDemo: () => void;
  onToggleDemoRun: () => void;
  onInjectDemoEvent: (kind: 'emergency' | 'encrypted') => void;
  onStopDemo: () => void;
  onOpenConnect: () => void;
  onOpenDiagnostic: () => void;
  onCopyActiveLog: () => void;
  onGoToAlerts: () => void;
}

const RX_WINDOW_MS = 3500;

export function LiveMonitorView({
  systems,
  activeSystems,
  filterType,
  onChangeFilter,
  unreadAlertsCount,
  isDark,
  watchlistKeys,
  onToggleWatch,
  onQuickCreateAlert,
  demoActive,
  demoRunning,
  onStartDemo,
  onToggleDemoRun,
  onInjectDemoEvent,
  onStopDemo,
  onOpenConnect,
  onOpenDiagnostic,
  onCopyActiveLog,
  onGoToAlerts,
}: LiveMonitorViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [onlyWatched, setOnlyWatched] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 400);
    return () => clearInterval(timer);
  }, []);

  function isTxWatched(tx: ParsedTransmission): boolean {
    if (tx.talkgroup && watchlistKeys.has(`tg:${tx.talkgroup.value}`)) return true;
    if (tx.radio && watchlistKeys.has(`rid:${tx.radio.value}`)) return true;
    return false;
  }

  const filterCounts = useMemo(() => {
    let clear = 0;
    let encrypted = 0;
    let emergency = 0;
    let priv = 0;
    for (const sys of activeSystems) {
      const list = sys.parsedTransmissions;
      const start = Math.max(0, list.length - 500);
      for (let i = list.length - 1; i >= start; i--) {
        const p = list[i];
        if (!p.talkgroup && !p.radio && !p.target && !p.frequency) continue;
        if (p.emergency) emergency++;
        else if (p.encrypted) encrypted++;
        else if (p.privateCall || p.target) priv++;
        else clear++;
      }
    }
    return {
      all: clear + encrypted + emergency + priv,
      clear,
      encrypted,
      emergency,
      private: priv,
    };
  }, [activeSystems]);

  const liveCards = useMemo(() => {
    const cards: { sys: DSDSystem; tx: ParsedTransmission }[] = [];
    for (const sys of activeSystems) {
      const txs = findActiveTransmissionsForSystem(sys, filterType);
      for (const tx of txs) {
        cards.push({ sys, tx });
      }
    }
    return cards.slice(0, 4);
  }, [activeSystems, filterType]);

  const analytics = useMemo(() => {
    let totalEvents = 0;
    let totalRadios = 0;
    let totalGroups = 0;
    const distinctFreqs = new Set<string>();

    const tgCounts = new Map<
      string,
      { tg: string; alias: string | null; sys: DSDSystem; count: number }
    >();
    const ridCounts = new Map<
      string,
      { rid: string; alias: string | null; sys: DSDSystem; count: number }
    >();
    const recentFeed: { sys: DSDSystem; tx: ParsedTransmission }[] = [];

    for (const sys of activeSystems) {
      totalEvents += sys.rawLogLines.length;
      totalRadios +=
        sys.files['DSDPlus.radios']?.parsed.filter((e) => !e.isComment).length || 0;
      totalGroups +=
        sys.files['DSDPlus.groups']?.parsed.filter((e) => !e.isComment).length || 0;

      const { tgMap, ridMap } = buildAliasMaps(sys.files);
      const ctxProto = detectProtocolFromContext(sys.rawLogLines, sys.activeEventFile);

      for (const rawT of sys.parsedTransmissions) {
        if (!rawT.talkgroup && !rawT.radio && !rawT.target && !rawT.frequency) continue;
        if (rawT.frequency) distinctFreqs.add(rawT.frequency);
        if (!matchesFilter(rawT, filterType)) continue;

        const tx = enrichTransmission(rawT, sys.files, ctxProto);
        if (tx.talkgroup) {
          const k = `${sys.id}::${tx.talkgroup.value}`;
          const prev = tgCounts.get(k);
          if (prev) prev.count++;
          else {
            tgCounts.set(k, {
              tg: tx.talkgroup.value,
              alias: tx.talkgroup.alias || tgMap.get(tx.talkgroup.value) || null,
              sys,
              count: 1,
            });
          }
        }
        if (tx.radio) {
          const k = `${sys.id}::${tx.radio.value}`;
          const prev = ridCounts.get(k);
          if (prev) prev.count++;
          else {
            ridCounts.set(k, {
              rid: tx.radio.value,
              alias: tx.radio.alias || ridMap.get(tx.radio.value) || null,
              sys,
              count: 1,
            });
          }
        }
        recentFeed.push({ sys, tx });
      }
    }

    recentFeed.sort(
      (a, b) =>
        (b.tx.timestampMs || 0) - (a.tx.timestampMs || 0) ||
        (b.tx.lineIndex || 0) - (a.tx.lineIndex || 0)
    );

    const topTGs = Array.from(tgCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    const topRIDs = Array.from(ridCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const displayedFeed = onlyWatched
      ? recentFeed.filter((item) => isTxWatched(item.tx))
      : recentFeed;

    return {
      totalEvents,
      totalRadios,
      totalGroups,
      distinctFreqCount: distinctFreqs.size,
      recentFeed: displayedFeed.slice(0, 36),
      topTGs,
      topRIDs,
    };
  }, [activeSystems, filterType, onlyWatched, watchlistKeys]);

  const tickColor = isDark ? '#94a3b8' : '#475569';
  const gridColor = isDark ? 'rgba(51,65,85,0.45)' : 'rgba(148,163,184,0.28)';

  const tgChartConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: analytics.topTGs.map(
          (t) => `${t.tg}${t.alias ? ` (${t.alias.slice(0, 14)})` : ''}`
        ),
        datasets: [
          {
            label: 'Llamadas',
            data: analytics.topTGs.map((t) => t.count),
            backgroundColor: analytics.topTGs.map((t) => `${t.sys.color}b3`),
            borderColor: analytics.topTGs.map((t) => t.sys.color),
            borderWidth: 1,
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            ticks: { color: tickColor, font: { size: 10, family: 'JetBrains Mono' } },
            grid: { color: gridColor },
          },
          y: {
            beginAtZero: true,
            ticks: { color: tickColor, font: { size: 11, family: 'JetBrains Mono' } },
            grid: { color: gridColor },
          },
        },
      },
    }),
    [analytics.topTGs, tickColor, gridColor]
  );

  const ridChartConfig = useMemo<ChartConfiguration>(
    () => ({
      type: 'bar',
      data: {
        labels: analytics.topRIDs.map(
          (r) => `${r.rid}${r.alias ? ` (${r.alias.slice(0, 14)})` : ''}`
        ),
        datasets: [
          {
            label: 'Transmisiones',
            data: analytics.topRIDs.map((r) => r.count),
            backgroundColor: analytics.topRIDs.map((r) => `${r.sys.color}b3`),
            borderColor: analytics.topRIDs.map((r) => r.sys.color),
            borderWidth: 1,
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            ticks: { color: tickColor, font: { size: 10, family: 'JetBrains Mono' } },
            grid: { color: gridColor },
          },
          y: {
            beginAtZero: true,
            ticks: { color: tickColor, font: { size: 11, family: 'JetBrains Mono' } },
            grid: { color: gridColor },
          },
        },
      },
    }),
    [analytics.topRIDs, tickColor, gridColor]
  );

  return (
    <div className="space-y-6">
      {demoActive && (
        <div className="rounded-xl bg-cyan-50 dark:bg-[#0b1220] border border-cyan-300 dark:border-[#22d3ee]/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                demoRunning ? 'bg-emerald-500 rx-pulse' : 'bg-amber-500'
              }`}
            />
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Simulador DSDPlus en vivo
            </span>
            <span className="text-slate-600 dark:text-slate-400">
              {demoRunning
                ? 'Generando ráfagas P25, DMR (TS1/TS2) y NXDN en tiempo real'
                : 'Simulación en pausa'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleDemoRun}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600"
            >
              {demoRunning ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-amber-600 dark:text-[#fbbf24]" />
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                  <span>Reanudar</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onInjectDemoEvent('emergency')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 text-xs font-medium text-red-700 dark:text-[#f87171] hover:bg-red-100 dark:hover:bg-red-500/25"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Inyectar emergencia</span>
            </button>
            <button
              type="button"
              onClick={() => onInjectDemoEvent('encrypted')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/40 text-xs font-medium text-amber-700 dark:text-[#fbbf24] hover:bg-amber-100 dark:hover:bg-amber-500/25"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Inyectar cifrado</span>
            </button>
            <button
              type="button"
              onClick={onStopDemo}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-[#f87171]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Quitar demo</span>
            </button>
          </div>
        </div>
      )}

      {activeSystems.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {activeSystems.map((sys) => {
            const protos =
              sys.detectedProtocols && sys.detectedProtocols.length > 0
                ? sys.detectedProtocols.join(' / ')
                : sys.detectedProtocol || 'Analizando...';
            const sourceTag =
              sys.source === 'remote'
                ? `${(sys.transportProtocol || 'https').toUpperCase()}${
                    sys.remotePort ? `:${sys.remotePort}` : ''
                  }`
                : 'Local';
            return (
              <div
                key={`proto-chip-${sys.id}`}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 text-xs"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: sys.color }}
                />
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[160px]">
                  {sys.name}
                </span>
                <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-[#a78bfa] border border-violet-200 dark:border-violet-500/30">
                  {protos}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {sourceTag}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {systems.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 p-8 text-center">
          <Radio className="w-8 h-8 text-sky-600 dark:text-[#38bdf8] mx-auto mb-3" />
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
            Conecta una fuente DSDPlus para comenzar
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl mx-auto mb-5">
            Puedes abrir una carpeta local de DSDPlus desde este navegador, crear un nodo de
            monitoreo remoto o probar la interfaz al instante con el simulador en vivo.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenConnect}
              className="px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-sm transition-colors"
            >
              Conectar primer sistema
            </button>
            <button
              type="button"
              onClick={onStartDemo}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#0f172a] dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-sm transition-colors"
            >
              <Play className="w-4 h-4 text-emerald-600 dark:text-[#4ade80]" />
              <span>Iniciar simulador DSDPlus</span>
            </button>
          </div>
        </div>
      ) : activeSystems.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-sm text-slate-600 dark:text-slate-400">
          Todos los sistemas están desactivados en el filtro lateral. Activa al menos uno para ver
          el tráfico en vivo.
        </div>
      ) : liveCards.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
          <p className="text-sm font-medium text-amber-600 dark:text-[#fbbf24] mb-1">
            Esperando transmisiones recientes
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {activeSystems.length} sistema(s) activo(s). Verifica que DSDPlus esté generando eventos
            en su archivo .event o envía una señal de prueba desde Monitoreo Remoto.
          </p>
        </div>
      ) : (
        <div
          className={`grid gap-4 ${
            liveCards.length > 1 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {liveCards.map(({ sys, tx }) => {
            const lastRx = sys.lastRxBySlot[tx.slotKey] || 0;
            const receiving = nowMs - lastRx < RX_WINDOW_MS;
            const protoText = tx.protocol || sys.detectedProtocol || 'Desconocido';
            const encText = tx.encrypted
              ? tx.encAlgorithm || 'Cifrado'
              : 'Voz clara';

            return (
              <div
                key={`${sys.id}-${tx.slotKey}`}
                className="rounded-xl bg-white dark:bg-gradient-to-br dark:from-[#0b1220] dark:via-[#162032] dark:to-[#0b1220] border p-5 transition-colors"
                style={{ borderColor: receiving ? '#16a34a' : `${sys.color}88` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2.5 min-w-0 text-xs">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        receiving
                          ? 'bg-[#16a34a] dark:bg-[#4ade80] rx-pulse'
                          : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {sys.name}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                    <span className="text-slate-600 dark:text-slate-400 flex items-center gap-1">
                      {sys.source === 'remote' ? (
                        <Globe className="w-3.5 h-3.5 text-cyan-600 dark:text-[#22d3ee]" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 text-sky-600 dark:text-[#38bdf8]" />
                      )}
                      {sys.source === 'remote'
                        ? `Remoto (${(sys.transportProtocol || 'https').toUpperCase()}${
                            sys.remotePort ? `:${sys.remotePort}` : ''
                          })`
                        : 'Local'}
                    </span>
                    {tx.slot && (
                      <>
                        <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                        <span className="font-mono text-cyan-700 dark:text-[#22d3ee] font-semibold">
                          TS {tx.slot}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                    <div
                      className="flex items-end gap-0.5 h-4 px-1"
                      aria-label={receiving ? 'Audio recibiendo' : 'En espera'}
                    >
                      {[0, 1, 2, 3, 4].map((bar) => (
                        <span
                          key={bar}
                          className={`w-0.5 rounded-xs ${
                            receiving
                              ? 'bg-sky-600 dark:bg-[#38bdf8] h-full audio-bar-active'
                              : 'bg-slate-300 dark:bg-slate-700 h-1'
                          }`}
                          style={
                            receiving ? { animationDelay: `${bar * 75}ms` } : undefined
                          }
                        />
                      ))}
                    </div>
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx.time || '—'}
                      {tx.date ? ` · ${tx.date}` : ''}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div className="rounded-lg bg-slate-50 dark:bg-[#0f172a]/80 border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {tx.talkgroup ? 'Talkgroup' : tx.target ? 'Destino' : 'Grupo'}
                      </span>
                      {tx.talkgroup && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleWatch(`tg:${tx.talkgroup!.value}`)}
                            className={`p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors ${
                              watchlistKeys.has(`tg:${tx.talkgroup.value}`)
                                ? 'text-amber-500 dark:text-[#fbbf24]'
                                : 'text-slate-400 hover:text-amber-500'
                            }`}
                            title="Fijar TG en seguimiento rápido"
                            aria-label="Fijar TG en seguimiento"
                          >
                            <Star
                              className="w-3.5 h-3.5"
                              fill={watchlistKeys.has(`tg:${tx.talkgroup.value}`) ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onQuickCreateAlert({
                                name: `TG ${tx.talkgroup!.value}${
                                  tx.talkgroup!.alias ? ` (${tx.talkgroup!.alias})` : ''
                                }`,
                                matchType: 'talkgroup',
                                pattern: tx.talkgroup!.value,
                                systemId: sys.id,
                              })
                            }
                            className="p-1 rounded text-slate-400 hover:text-sky-600 dark:hover:text-[#38bdf8] hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                            title="Crear alerta para este Talkgroup"
                            aria-label="Crear alerta para este Talkgroup"
                          >
                            <BellPlus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    {tx.talkgroup ? (
                      <>
                        <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700 dark:text-[#4ade80]">
                          TG {tx.talkgroup.value}
                        </div>
                        <div
                          className={`text-sm mt-1 truncate ${
                            tx.talkgroup.alias
                              ? 'text-slate-900 dark:text-slate-100 font-medium'
                              : 'text-slate-400 dark:text-slate-500 italic'
                          }`}
                        >
                          {tx.talkgroup.alias || 'Sin alias registrado'}
                        </div>
                      </>
                    ) : tx.target ? (
                      <>
                        <div className="font-mono tabular-nums text-2xl font-bold text-violet-700 dark:text-[#a78bfa]">
                          TGT {tx.target.value}
                        </div>
                        <div className="text-sm mt-1 text-slate-800 dark:text-slate-200 truncate">
                          {tx.target.alias || 'Llamada privada'}
                        </div>
                      </>
                    ) : (
                      <div className="text-sm text-slate-400 dark:text-slate-500">—</div>
                    )}
                  </div>

                  <div className="rounded-lg bg-slate-50 dark:bg-[#0f172a]/80 border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Radio origen
                      </span>
                      {tx.radio && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleWatch(`rid:${tx.radio!.value}`)}
                            className={`p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors ${
                              watchlistKeys.has(`rid:${tx.radio.value}`)
                                ? 'text-amber-500 dark:text-[#fbbf24]'
                                : 'text-slate-400 hover:text-amber-500'
                            }`}
                            title="Fijar Radio ID en seguimiento rápido"
                            aria-label="Fijar Radio ID en seguimiento"
                          >
                            <Star
                              className="w-3.5 h-3.5"
                              fill={watchlistKeys.has(`rid:${tx.radio.value}`) ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onQuickCreateAlert({
                                name: `RID ${tx.radio!.value}${
                                  tx.radio!.alias ? ` (${tx.radio!.alias})` : ''
                                }`,
                                matchType: 'radio',
                                pattern: tx.radio!.value,
                                systemId: sys.id,
                              })
                            }
                            className="p-1 rounded text-slate-400 hover:text-sky-600 dark:hover:text-[#38bdf8] hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                            title="Crear alerta para este Radio ID"
                            aria-label="Crear alerta para este Radio ID"
                          >
                            <BellPlus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    {tx.radio ? (
                      <>
                        <div className="font-mono tabular-nums text-2xl font-bold text-amber-600 dark:text-[#fbbf24]">
                          RID {tx.radio.value}
                        </div>
                        <div
                          className={`text-sm mt-1 truncate ${
                            tx.radio.alias
                              ? 'text-slate-900 dark:text-slate-100 font-medium'
                              : 'text-slate-400 dark:text-slate-500 italic'
                          }`}
                        >
                          {tx.radio.alias || 'Sin alias registrado'}
                        </div>
                      </>
                    ) : (
                      <div className="text-sm text-slate-400 dark:text-slate-500">—</div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs pb-3 border-b border-slate-200 dark:border-slate-800/80">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Protocolo: </span>
                    <span className="font-mono font-semibold text-violet-700 dark:text-[#a78bfa]">
                      {protoText}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Frecuencia: </span>
                    <span className="font-mono tabular-nums font-semibold text-sky-700 dark:text-[#38bdf8]">
                      {tx.frequency ? `${tx.frequency} MHz` : '—'}
                    </span>
                  </div>
                  {tx.channel && (
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Canal: </span>
                      <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {tx.channel}
                      </span>
                    </div>
                  )}
                  {tx.cc && (
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Color Code: </span>
                      <span className="font-mono tabular-nums text-cyan-700 dark:text-[#22d3ee]">
                        {tx.cc}
                      </span>
                    </div>
                  )}
                  {tx.nac && (
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">NAC: </span>
                      <span className="font-mono tabular-nums text-amber-600 dark:text-[#fbbf24]">
                        {tx.nac}
                      </span>
                    </div>
                  )}
                  {tx.site && (
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Site: </span>
                      <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {tx.site}
                      </span>
                    </div>
                  )}
                  {tx.duration && (
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Duración: </span>
                      <span className="font-mono tabular-nums text-emerald-700 dark:text-[#4ade80]">
                        {tx.duration}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-1">
                    {tx.encrypted ? (
                      <Lock className="w-3.5 h-3.5 text-red-600 dark:text-[#f87171]" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                    )}
                    <span
                      className={`font-semibold ${
                        tx.encrypted
                          ? 'text-red-600 dark:text-[#f87171]'
                          : 'text-emerald-700 dark:text-[#4ade80]'
                      }`}
                    >
                      {encText}
                    </span>
                  </div>
                  {tx.emergency && (
                    <div className="flex items-center gap-1 text-red-600 dark:text-[#f87171] font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Emergencia</span>
                    </div>
                  )}
                </div>

                <div
                  className="mt-2.5 font-mono text-xs text-slate-500 dark:text-slate-400 truncate"
                  title={tx.raw}
                >
                  {tx.raw}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Segmented Filter Bar & Quick Utilities */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 rounded-xl p-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'all', label: 'Todas' },
              { id: 'clear', label: 'Voz clara' },
              { id: 'encrypted', label: 'Encriptado' },
              { id: 'emergency', label: 'Emergencias' },
              { id: 'private', label: 'Privado' },
            ] as { id: FilterType; label: string }[]
          ).map((f) => {
            const active = filterType === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onChangeFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-2 ${
                  active
                    ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    active ? 'text-white/85 dark:text-[#0f172a]/80' : 'text-slate-400'
                  }`}
                >
                  {filterCounts[f.id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyWatched((w) => !w)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              onlyWatched
                ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-[#fbbf24]/60 text-amber-700 dark:text-[#fbbf24]'
                : 'bg-slate-50 dark:bg-[#0f172a] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Filtrar solo Talkgroups o Radios fijados"
          >
            <Star
              className="w-3.5 h-3.5 text-amber-500 dark:text-[#fbbf24]"
              fill={onlyWatched ? 'currentColor' : 'none'}
            />
            <span>Fijados ({watchlistKeys.size})</span>
          </button>
          {!demoActive && (
            <button
              type="button"
              onClick={onStartDemo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-[#4ade80] transition-colors whitespace-nowrap"
              title="Iniciar flujo simulado DSDPlus para pruebas"
            >
              <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              <span>Simulador</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenDiagnostic}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Diagnóstico</span>
          </button>
          <button
            type="button"
            onClick={onCopyActiveLog}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            <ClipboardCopy className="w-3.5 h-3.5" />
            <span>Copiar últimas 50</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sistemas activos</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-sky-600 dark:text-[#38bdf8] mt-1">
            {activeSystems.length} / {systems.length}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Eventos capturados</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {analytics.totalEvents.toLocaleString('es-ES')}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Frecuencias activas</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-cyan-600 dark:text-[#22d3ee] mt-1">
            {analytics.distinctFreqCount}
          </div>
        </div>
        <button
          type="button"
          onClick={onGoToAlerts}
          className="text-left rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 p-4 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Alertas sin leer</div>
          <div
            className={`font-mono tabular-nums text-2xl font-bold mt-1 ${
              unreadAlertsCount > 0
                ? 'text-red-600 dark:text-[#f87171]'
                : 'text-emerald-600 dark:text-[#4ade80]'
            }`}
          >
            {unreadAlertsCount}
          </div>
        </button>
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Radios en DB</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-amber-600 dark:text-[#fbbf24] mt-1">
            {analytics.totalRadios}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Talkgroups en DB</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-emerald-600 dark:text-[#4ade80] mt-1">
            {analytics.totalGroups}
          </div>
        </div>
      </div>

      {/* Live Feed + Top Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Actividad reciente
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {analytics.recentFeed.length} eventos
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
            {analytics.recentFeed.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No hay tráfico registrado bajo el filtro actual.
              </div>
            ) : (
              analytics.recentFeed.map(({ sys, tx }, idx) => {
                const watched = isTxWatched(tx);
                const watchKey = tx.talkgroup
                  ? `tg:${tx.talkgroup.value}`
                  : tx.radio
                  ? `rid:${tx.radio.value}`
                  : null;
                return (
                  <div
                    key={`${sys.id}-${tx.lineIndex ?? idx}-${idx}`}
                    className={`group px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                      watched ? 'bg-amber-50/50 dark:bg-amber-500/5' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: sys.color }}
                        />
                        <span className="font-medium text-slate-900 dark:text-slate-200 truncate">
                          {sys.name}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${
                            tx.emergency
                              ? 'text-red-600 dark:text-[#f87171]'
                              : tx.encrypted
                              ? 'text-orange-600 dark:text-[#fb923c]'
                              : tx.privateCall
                              ? 'text-violet-600 dark:text-[#a78bfa]'
                              : 'text-sky-600 dark:text-[#38bdf8]'
                          }`}
                        >
                          {tx.emergency
                            ? 'Emergencia'
                            : tx.encrypted
                            ? tx.encAlgorithm || 'Cifrado'
                            : tx.callType || 'Llamada'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {watchKey && (
                          <button
                            type="button"
                            onClick={() => onToggleWatch(watchKey)}
                            className={`p-1 rounded transition-colors ${
                              watched
                                ? 'text-amber-500 dark:text-[#fbbf24]'
                                : 'text-slate-400 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:text-amber-500'
                            }`}
                            title={watched ? 'Quitar de fijados' : 'Fijar en seguimiento'}
                            aria-label="Fijar señal"
                          >
                            <Star
                              className="w-3.5 h-3.5"
                              fill={watched ? 'currentColor' : 'none'}
                            />
                          </button>
                        )}
                        {(tx.talkgroup || tx.radio) && (
                          <button
                            type="button"
                            onClick={() =>
                              tx.talkgroup
                                ? onQuickCreateAlert({
                                    name: `TG ${tx.talkgroup.value}${
                                      tx.talkgroup.alias ? ` (${tx.talkgroup.alias})` : ''
                                    }`,
                                    matchType: 'talkgroup',
                                    pattern: tx.talkgroup.value,
                                    systemId: sys.id,
                                  })
                                : onQuickCreateAlert({
                                    name: `RID ${tx.radio!.value}${
                                      tx.radio!.alias ? ` (${tx.radio!.alias})` : ''
                                    }`,
                                    matchType: 'radio',
                                    pattern: tx.radio!.value,
                                    systemId: sys.id,
                                  })
                            }
                            className="p-1 rounded text-slate-400 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:text-sky-600 dark:hover:text-[#38bdf8] transition-colors"
                            title="Crear alerta rápida"
                            aria-label="Crear alerta rápida"
                          >
                            <BellPlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {tx.time || '—'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
                      {tx.talkgroup && (
                        <span className="text-emerald-700 dark:text-[#4ade80]">
                          TG {tx.talkgroup.value}
                          {tx.talkgroup.alias ? (
                            <span className="font-sans text-slate-700 dark:text-slate-300 ml-1">
                              ({tx.talkgroup.alias})
                            </span>
                          ) : null}
                        </span>
                      )}
                      {tx.radio && (
                        <span className="text-amber-600 dark:text-[#fbbf24]">
                          RID {tx.radio.value}
                          {tx.radio.alias ? (
                            <span className="font-sans text-slate-700 dark:text-slate-300 ml-1">
                              ({tx.radio.alias})
                            </span>
                          ) : null}
                        </span>
                      )}
                      {tx.frequency && (
                        <span className="text-sky-700 dark:text-[#38bdf8]">
                          {tx.frequency} MHz
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="xl:col-span-6 space-y-5">
          <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Top Talkgroups
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Volumen de llamadas
              </span>
            </div>
            {analytics.topTGs.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Sin datos suficientes
              </div>
            ) : (
              <ChartCanvas config={tgChartConfig} heightClass="h-56" />
            )}
          </div>

          <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Top Radios
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Transmisiones por RID
              </span>
            </div>
            {analytics.topRIDs.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Sin datos suficientes
              </div>
            ) : (
              <ChartCanvas config={ridChartConfig} heightClass="h-56" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
