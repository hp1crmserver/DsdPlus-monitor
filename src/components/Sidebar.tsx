import {
  Activity,
  BarChart3,
  Bell,
  Database,
  FileText,
  FolderOpen,
  Globe,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import type { DSDSystem } from '../types/dsdplus.ts';
import { AppLogo } from './AppLogo.tsx';

export type NavTab =
  | 'live'
  | 'occupancy'
  | 'alerts'
  | 'remote'
  | 'events'
  | 'database';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  systems: DSDSystem[];
  activeSystemIds: Set<string>;
  onToggleSystem: (id: string) => void;
  onOpenConnect: () => void;
  onOpenManage: () => void;
  unreadAlertsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof Activity }[] = [
  { id: 'live', label: 'Monitor en Vivo', icon: Activity },
  { id: 'occupancy', label: 'Ocupación y Tráfico', icon: BarChart3 },
  { id: 'alerts', label: 'Alertas', icon: Bell },
  { id: 'remote', label: 'Monitoreo Remoto', icon: Globe },
  { id: 'events', label: 'Eventos (.event)', icon: FileText },
  { id: 'database', label: 'Base de Datos', icon: Database },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  systems,
  activeSystemIds,
  onToggleSystem,
  onOpenConnect,
  onOpenManage,
  unreadAlertsCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const sidebarBody = (
    <div className="flex h-full flex-col bg-white dark:bg-[#0b1220] border-r border-slate-200 dark:border-slate-800 w-64 shrink-0 transition-colors">
      <div className="flex items-center justify-between px-4 h-16 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <AppLogo className="w-8 h-8 shrink-0" />
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
              DSDPlus Monitor
            </span>
            <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-[#38bdf8] border border-sky-200 dark:border-sky-500/30 shrink-0">
              v2.0
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Cerrar menú"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-sky-50 dark:bg-[#1e293b] text-sky-700 dark:text-[#38bdf8]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/50'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'alerts' && unreadAlertsCount > 0 && (
                <span className="font-mono tabular-nums text-xs font-semibold text-red-600 dark:text-[#f87171]">
                  {unreadAlertsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mt-2 px-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Sistemas ({systems.length})
          </span>
          {systems.length > 0 && (
            <button
              type="button"
              onClick={onOpenManage}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-[#38bdf8] flex items-center gap-1 transition-colors"
              title="Gestionar sistemas"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Gestionar</span>
            </button>
          )}
        </div>

        {systems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Sin fuentes conectadas. Conecta una carpeta local de DSDPlus o crea un nodo remoto.
          </div>
        ) : (
          <div className="space-y-1.5">
            {systems.map((sys) => {
              const active = activeSystemIds.has(sys.id);
              const protoLabel =
                sys.detectedProtocols && sys.detectedProtocols.length > 1
                  ? `${sys.detectedProtocols[0]}+`
                  : sys.detectedProtocol || '—';
              return (
                <button
                  key={sys.id}
                  type="button"
                  onClick={() => onToggleSystem(sys.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs border transition-colors ${
                    active
                      ? 'bg-slate-50 dark:bg-[#1e293b] border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                      : 'bg-transparent border-slate-200/70 dark:border-slate-800/70 text-slate-400 dark:text-slate-500 opacity-65 hover:opacity-90'
                  }`}
                  title={
                    sys.detectedProtocols && sys.detectedProtocols.length > 0
                      ? `Protocolo detectado: ${sys.detectedProtocols.join(', ')}`
                      : 'Sin protocolo detectado aún'
                  }
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: sys.color }}
                    />
                    <span className="truncate font-medium">{sys.name}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-slate-400 shrink-0 ml-2">
                    <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-[#a78bfa] border border-violet-200 dark:border-violet-500/30">
                      {protoLabel}
                    </span>
                    {sys.source === 'remote' ? (
                      <Globe className="w-3.5 h-3.5 text-cyan-600 dark:text-[#22d3ee]" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-sky-600 dark:text-[#38bdf8]" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            onOpenConnect();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-sm transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Conectar sistema</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block h-screen sticky top-0">{sidebarBody}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
}
