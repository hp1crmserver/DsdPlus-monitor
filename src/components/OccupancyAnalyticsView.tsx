import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { BarChart3, Download, Search } from 'lucide-react';
import type { DSDSystem } from '../types/dsdplus.ts';
import {
  computeFrequencyOccupancy,
  computeTimeSeries,
  detectProtocolFromContext,
} from '../utils/dsdParser.ts';
import { ChartCanvas } from './ChartCanvas.tsx';

interface OccupancyAnalyticsViewProps {
  activeSystems: DSDSystem[];
  isDark: boolean;
}

export function OccupancyAnalyticsView({
  activeSystems,
  isDark,
}: OccupancyAnalyticsViewProps) {
  const [bucketMinutes, setBucketMinutes] = useState<number>(5);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const occupancyStats = useMemo(
    () => computeFrequencyOccupancy(activeSystems, Date.now()),
    [activeSystems]
  );

  const timeSeries = useMemo(
    () => computeTimeSeries(activeSystems, bucketMinutes, 12),
    [activeSystems, bucketMinutes]
  );

  const summary = useMemo(() => {
    let totalCalls = 0;
    let totalAirtimeSec = 0;
    let totalEncrypted = 0;
    let totalEmergency = 0;
    const protoMap = new Map<string, number>();

    for (const s of occupancyStats) {
      totalCalls += s.callCount;
      totalAirtimeSec += s.estimatedDurationSec;
      totalEncrypted += s.encryptedCount;
      totalEmergency += s.emergencyCount;
      const p = s.protocol || 'Otro';
      protoMap.set(p, (protoMap.get(p) || 0) + s.callCount);
    }

    for (const sys of activeSystems) {
      if (occupancyStats.length === 0 && sys.rawLogLines.length > 0) {
        const p = detectProtocolFromContext(sys.rawLogLines, sys.activeEventFile) || 'Otro';
        protoMap.set(p, (protoMap.get(p) || 0) + sys.rawLogLines.length);
      }
    }

    const peak = occupancyStats[0] || null;
    const encryptedPct =
      totalCalls > 0 ? Math.round((totalEncrypted / totalCalls) * 1000) / 10 : 0;

    return {
      freqCount: occupancyStats.length,
      totalCalls,
      totalAirtimeSec: Math.round(totalAirtimeSec),
      encryptedPct,
      totalEmergency,
      peak,
      protoEntries: Array.from(protoMap.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [occupancyStats, activeSystems]);

  const filteredStats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return occupancyStats;
    return occupancyStats.filter(
      (s) =>
        s.frequency.toLowerCase().includes(q) ||
        s.systemName.toLowerCase().includes(q) ||
        (s.protocol && s.protocol.toLowerCase().includes(q)) ||
        (s.lastTg && s.lastTg.toLowerCase().includes(q)) ||
        (s.channel && s.channel.toLowerCase().includes(q))
    );
  }, [occupancyStats, searchQuery]);

  function handleExportCsv() {
    if (!filteredStats.length) return;
    const esc = (v: string | number | null | undefined) => {
      const s = v === null || v === undefined ? '' : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Frecuencia',
      'Canal',
      'Sistema',
      'Protocolo',
      'Llamadas',
      'Airtime_s',
      'Ocupacion_pct',
      'Cifradas',
      'Emergencias',
      'Ultimo_TG_RID',
      'Estado',
    ];
    const rows = filteredStats.map((s) =>
      [
        s.frequency,
        s.channel || '',
        s.systemName,
        s.protocol || '',
        s.callCount,
        Math.round(s.estimatedDurationSec),
        s.occupancyPct,
        s.encryptedCount,
        s.emergencyCount,
        s.lastTg || s.lastRid || '',
        s.isActiveNow ? 'Activa' : 'Libre',
      ]
        .map(esc)
        .join(',')
    );
    const csv = `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ocupacion_frecuencias_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tickColor = isDark ? '#94a3b8' : '#475569';
  const yLabelColor = isDark ? '#e2e8f0' : '#1e293b';
  const legendColor = isDark ? '#cbd5e1' : '#334155';
  const gridColor = isDark ? 'rgba(51,65,85,0.45)' : 'rgba(148,163,184,0.28)';
  const surfaceBorderColor = isDark ? '#1e293b' : '#ffffff';

  const occupancyBarConfig = useMemo<ChartConfiguration>(() => {
    const top = occupancyStats.slice(0, 12);
    return {
      type: 'bar',
      data: {
        labels: top.map((s) =>
          s.frequency.includes('MHz') || s.frequency.startsWith('Ch ')
            ? s.frequency
            : `${s.frequency} MHz`
        ),
        datasets: [
          {
            label: 'Ocupación (%)',
            data: top.map((s) => s.occupancyPct),
            backgroundColor: top.map((s) => `${s.systemColor}bf`),
            borderColor: top.map((s) => s.systemColor),
            borderWidth: 1,
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const item = top[ctx.dataIndex];
                return `${item.occupancyPct}% (${item.callCount} llamadas · ${Math.round(
                  item.estimatedDurationSec
                )}s)`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            max: 100,
            ticks: {
              color: tickColor,
              font: { size: 11, family: 'JetBrains Mono' },
              callback: (v) => `${v}%`,
            },
            grid: { color: gridColor },
          },
          y: {
            ticks: { color: yLabelColor, font: { size: 11, family: 'JetBrains Mono' } },
            grid: { display: false },
          },
        },
      },
    };
  }, [occupancyStats, tickColor, yLabelColor, gridColor]);

  const timeSeriesConfig = useMemo<ChartConfiguration>(() => {
    return {
      type: 'bar',
      data: {
        labels: timeSeries.map((b) => b.label),
        datasets: [
          {
            label: 'Voz clara',
            data: timeSeries.map((b) => b.clear),
            backgroundColor: 'rgba(22, 163, 74, 0.8)',
            borderRadius: 3,
          },
          {
            label: 'Cifrado',
            data: timeSeries.map((b) => b.encrypted),
            backgroundColor: 'rgba(217, 119, 6, 0.85)',
            borderRadius: 3,
          },
          {
            label: 'Emergencia',
            data: timeSeries.map((b) => b.emergency),
            backgroundColor: 'rgba(220, 38, 38, 0.9)',
            borderRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: legendColor, boxWidth: 12, font: { size: 11 } },
          },
        },
        scales: {
          x: {
            stacked: true,
            ticks: { color: tickColor, font: { size: 10, family: 'JetBrains Mono' } },
            grid: { color: gridColor },
          },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { color: tickColor, font: { size: 11, family: 'JetBrains Mono' } },
            grid: { color: gridColor },
          },
        },
      },
    };
  }, [timeSeries, legendColor, tickColor, gridColor]);

  const protocolDoughnutConfig = useMemo<ChartConfiguration>(() => {
    const palette = ['#0284c7', '#7c3aed', '#16a34a', '#d97706', '#0891b2', '#dc2626'];
    return {
      type: 'doughnut',
      data: {
        labels: summary.protoEntries.map(([p]) => p),
        datasets: [
          {
            data: summary.protoEntries.map(([, c]) => c),
            backgroundColor: summary.protoEntries.map((_, i) => palette[i % palette.length]),
            borderColor: surfaceBorderColor,
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: legendColor, boxWidth: 12, padding: 14, font: { size: 11 } },
          },
        },
      },
    };
  }, [summary.protoEntries, legendColor, surfaceBorderColor]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Frecuencias observadas</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-sky-600 dark:text-[#38bdf8] mt-1">
            {summary.freqCount}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {summary.totalCalls.toLocaleString('es-ES')} transmisiones
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Frecuencia más ocupada</div>
          <div className="font-mono tabular-nums text-xl font-bold text-cyan-600 dark:text-[#22d3ee] mt-1 truncate">
            {summary.peak ? summary.peak.frequency : '—'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {summary.peak ? `${summary.peak.occupancyPct}% del tráfico` : 'Sin datos'}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Tiempo de aire estimado</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-emerald-600 dark:text-[#4ade80] mt-1">
            {summary.totalAirtimeSec >= 60
              ? `${(summary.totalAirtimeSec / 60).toFixed(1)} min`
              : `${summary.totalAirtimeSec} s`}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Suma de ráfagas medidas
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Tráfico cifrado</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-amber-600 dark:text-[#fbbf24] mt-1">
            {summary.encryptedPct}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {summary.totalEmergency} emergencia(s)
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ocupación por Frecuencia (%)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Porcentaje relativo de uso del espectro detectado
              </p>
            </div>
            <BarChart3 className="w-4 h-4 text-sky-600 dark:text-[#38bdf8]" />
          </div>
          {occupancyStats.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              Conecta un sistema o envía eventos para calcular la ocupación por frecuencia.
            </div>
          ) : (
            <ChartCanvas config={occupancyBarConfig} heightClass="h-72" />
          )}
        </div>

        <div className="xl:col-span-6 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Densidad de Tráfico en el Tiempo
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Distribución temporal por tipo de señal
              </p>
            </div>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#0f172a] p-1 rounded-lg border border-slate-200 dark:border-slate-700">
              {[1, 5, 15].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBucketMinutes(m)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${
                    bucketMinutes === m
                      ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>
          {timeSeries.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              Sin marcas temporales suficientes en el flujo actual.
            </div>
          ) : (
            <ChartCanvas config={timeSeriesConfig} heightClass="h-72" />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-4 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
            Distribución por Protocolo
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            P25, DMR, NXDN y otros modos detectados
          </p>
          {summary.protoEntries.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              Sin protocolos detectados
            </div>
          ) : (
            <ChartCanvas config={protocolDoughnutConfig} heightClass="h-64" />
          )}
        </div>

        <div className="xl:col-span-8 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Matriz de Ocupación de Frecuencias
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Detalle por canal, sistema, carga y última señal registrada
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrar frecuencia, TG o sistema..."
                  className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
                />
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredStats.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-45 transition-colors whitespace-nowrap"
                title="Descargar reporte en CSV"
              >
                <Download className="w-3.5 h-3.5 text-sky-600 dark:text-[#38bdf8]" />
                <span>Exportar CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 dark:bg-[#0b1220] text-slate-500 dark:text-slate-400 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="py-3 px-4 font-semibold">Frecuencia / Canal</th>
                  <th className="py-3 px-4 font-semibold">Sistema</th>
                  <th className="py-3 px-4 font-semibold">Protocolo</th>
                  <th className="py-3 px-4 font-semibold text-right">Llamadas</th>
                  <th className="py-3 px-4 font-semibold text-right">Airtime</th>
                  <th className="py-3 px-4 font-semibold">Ocupación</th>
                  <th className="py-3 px-4 font-semibold">Último TG / RID</th>
                  <th className="py-3 px-4 font-semibold">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredStats.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      No hay frecuencias que coincidan con el filtro actual.
                    </td>
                  </tr>
                ) : (
                  filteredStats.map((s) => (
                    <tr key={s.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-sky-700 dark:text-[#38bdf8] whitespace-nowrap">
                        {s.frequency}
                        {s.channel && !s.frequency.includes('Ch ') && (
                          <span className="text-slate-400 font-normal ml-1.5">
                            (Ch {s.channel})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 text-slate-800 dark:text-slate-200">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: s.systemColor }}
                          />
                          {s.systemName}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-violet-700 dark:text-[#a78bfa] whitespace-nowrap">
                        {s.protocol || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-800 dark:text-slate-200">
                        {s.callCount}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                        {Math.round(s.estimatedDurationSec)}s
                      </td>
                      <td className="py-3 px-4 min-w-[140px]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 dark:bg-[#0f172a] rounded-full overflow-hidden border border-slate-200 dark:border-slate-800">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(100, Math.max(3, s.occupancyPct))}%`,
                                backgroundColor: s.systemColor,
                              }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 w-11 text-right">
                            {s.occupancyPct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 max-w-[180px] truncate">
                        {s.lastTg || s.lastRid || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            s.isActiveNow
                              ? 'text-emerald-600 dark:text-[#4ade80]'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {s.isActiveNow ? 'Activa' : 'Libre'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
