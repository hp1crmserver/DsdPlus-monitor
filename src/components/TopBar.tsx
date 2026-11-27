import { Menu, Monitor, Moon, Plus, RefreshCw, Sun, Volume2, VolumeX } from 'lucide-react';
import type { NavTab } from './Sidebar.tsx';
import { AppLogo } from './AppLogo.tsx';

export type ThemeMode = 'system' | 'light' | 'dark';

interface TopBarProps {
  activeTab: NavTab;
  wsConnected: boolean;
  staticMode: boolean;
  autoRefresh: boolean;
  onToggleAutoRefresh: (checked: boolean) => void;
  refreshIntervalMs: number;
  onChangeRefreshInterval: (ms: number) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  lastUpdatedAt: number | null;
  onManualRefresh: () => void;
  onOpenConnect: () => void;
  onOpenMobileMenu: () => void;
}

const TAB_TITLES: Record<NavTab, string> = {
  live: 'Panel / Monitor en Vivo',
  occupancy: 'Estadísticas / Ocupación de Frecuencias',
  alerts: 'Alertas / Señales de Interés',
  remote: 'Red / Monitoreo Remoto',
  events: 'Registros / Flujo .event',
  database: 'Configuración / Base de Datos DSDPlus',
};

const THEME_LABELS: Record<ThemeMode, string> = {
  system: 'Sistema',
  light: 'Claro',
  dark: 'Oscuro',
};

export function TopBar({
  activeTab,
  wsConnected,
  staticMode,
  autoRefresh,
  onToggleAutoRefresh,
  refreshIntervalMs,
  onChangeRefreshInterval,
  soundEnabled,
  onToggleSound,
  themeMode,
  onCycleTheme,
  lastUpdatedAt,
  onManualRefresh,
  onOpenConnect,
  onOpenMobileMenu,
}: TopBarProps) {
  const timeLabel = lastUpdatedAt
    ? new Date(lastUpdatedAt).toLocaleTimeString('es-ES', { hour12: false })
    : '—';

  const ThemeIcon =
    themeMode === 'light' ? Sun : themeMode === 'dark' ? Moon : Monitor;

  return (
    <header className="h-16 px-4 lg:px-6 bg-white dark:bg-[#0f172a] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-30 transition-colors">
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Abrir navegación"
        >
          <Menu className="w-5 h-5" />
        </button>
        <AppLogo className="w-7 h-7 shrink-0 lg:hidden" />
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            {TAB_TITLES[activeTab]}
          </h1>
          <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-[#38bdf8] border border-sky-200 dark:border-sky-500/30 shrink-0">
            v2.0
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span
            className={`w-2 h-2 rounded-full ${
              staticMode
                ? 'bg-sky-500'
                : wsConnected
                ? 'bg-[#16a34a] dark:bg-[#4ade80]'
                : 'bg-[#dc2626] dark:bg-[#f87171]'
            }`}
          />
          <span className="whitespace-nowrap">
            {staticMode
              ? 'Modo local'
              : wsConnected
              ? 'Stream activo'
              : 'Reconectando'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
            {timeLabel}
          </span>
        </div>

        <label className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 rounded-lg cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => onToggleAutoRefresh(e.target.checked)}
            className="accent-sky-600 dark:accent-[#38bdf8] cursor-pointer"
          />
          <span>Auto</span>
        </label>

        <select
          value={refreshIntervalMs}
          onChange={(e) => onChangeRefreshInterval(Number(e.target.value))}
          aria-label="Intervalo de refresco"
          className="hidden sm:block bg-slate-100 dark:bg-[#1e293b] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono"
        >
          <option value={250}>250 ms</option>
          <option value={500}>500 ms</option>
          <option value={1000}>1 s</option>
          <option value={2000}>2 s</option>
          <option value={5000}>5 s</option>
          <option value={10000}>10 s</option>
        </select>

        <button
          type="button"
          onClick={onCycleTheme}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0"
          title={`Tema actual: ${THEME_LABELS[themeMode]}. Clic para cambiar entre Claro, Oscuro y Sistema`}
          aria-label={`Cambiar tema (actual: ${THEME_LABELS[themeMode]})`}
        >
          <ThemeIcon className="w-3.5 h-3.5 text-sky-600 dark:text-[#38bdf8]" />
          <span className="hidden md:inline">{THEME_LABELS[themeMode]}</span>
        </button>

        <button
          type="button"
          onClick={onManualRefresh}
          className="p-2 rounded-lg bg-slate-100 dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600 transition-colors shrink-0"
          title="Actualizar ahora"
          aria-label="Actualizar ahora"
        >
          <RefreshCw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleSound}
          className={`p-2 rounded-lg border transition-colors shrink-0 ${
            soundEnabled
              ? 'bg-slate-100 dark:bg-[#1e293b] border-slate-200 dark:border-slate-700 text-sky-600 dark:text-[#38bdf8] hover:border-slate-300 dark:hover:border-slate-600'
              : 'bg-slate-100 dark:bg-[#1e293b] border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
          title={soundEnabled ? 'Silenciar alertas sonoras' : 'Activar alertas sonoras'}
          aria-label={soundEnabled ? 'Silenciar alertas sonoras' : 'Activar alertas sonoras'}
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenConnect}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Añadir sistema</span>
          <span className="sm:hidden">Añadir</span>
        </button>
      </div>
    </header>
  );
}
