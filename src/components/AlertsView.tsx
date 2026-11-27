import { useState, type FormEvent } from 'react';
import { Bell, Check, CheckCheck, Plus, Trash2, Volume2, VolumeX } from 'lucide-react';
import type {
  AlertMatchType,
  AlertRule,
  AlertSeverity,
  AlertTriggerEvent,
  DSDSystem,
} from '../types/dsdplus.ts';

interface AlertsViewProps {
  systems: DSDSystem[];
  rules: AlertRule[];
  alertEvents: AlertTriggerEvent[];
  onCreateRule: (input: {
    name: string;
    matchType: AlertMatchType;
    pattern: string;
    systemId: string;
    severity: AlertSeverity;
    sound: boolean;
    desktopNotify: boolean;
  }) => Promise<void>;
  onToggleRule: (rule: AlertRule, field: 'enabled' | 'sound') => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onAckAlert: (id: string) => Promise<void>;
  onAckAllAlerts: () => Promise<void>;
  onClearAlertEvents: () => Promise<void>;
}

const MATCH_TYPE_LABELS: Record<AlertMatchType, string> = {
  talkgroup: 'Talkgroup (TGID / Alias)',
  radio: 'Radio (RID / Alias)',
  frequency: 'Frecuencia (MHz)',
  emergency: 'Señal de Emergencia',
  encrypted: 'Tráfico Cifrado',
  nac_cc: 'NAC / Color Code / RAN',
  keyword: 'Texto / Palabra clave en log',
};

const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  critical: 'Crítica',
  high: 'Alta',
  info: 'Informativa',
};

export function AlertsView({
  systems,
  rules,
  alertEvents,
  onCreateRule,
  onToggleRule,
  onDeleteRule,
  onAckAlert,
  onAckAllAlerts,
  onClearAlertEvents,
}: AlertsViewProps) {
  const [name, setName] = useState('');
  const [matchType, setMatchType] = useState<AlertMatchType>('talkgroup');
  const [pattern, setPattern] = useState('');
  const [systemId, setSystemId] = useState('__all__');
  const [severity, setSeverity] = useState<AlertSeverity>('high');
  const [sound, setSound] = useState(true);
  const [desktopNotify, setDesktopNotify] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);

  const needsPattern = matchType !== 'emergency' && matchType !== 'encrypted';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (needsPattern && !pattern.trim()) return;
    setSubmitting(true);
    try {
      await onCreateRule({
        name: name.trim() || `${MATCH_TYPE_LABELS[matchType]} ${pattern.trim()}`.trim(),
        matchType,
        pattern: needsPattern ? pattern.trim() : '',
        systemId,
        severity,
        sound,
        desktopNotify,
      });
      setName('');
      setPattern('');
    } finally {
      setSubmitting(false);
    }
  }

  async function requestDesktopPerm(checked: boolean) {
    if (!checked) {
      setDesktopNotify(false);
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      const res = await Notification.requestPermission();
      setDesktopNotify(res === 'granted');
    } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      setDesktopNotify(true);
    } else {
      setDesktopNotify(false);
    }
  }

  const displayedEvents = onlyUnread
    ? alertEvents.filter((ev) => !ev.acknowledged)
    : alertEvents;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-5 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5 space-y-4"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nueva regla de alerta
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configura señales de interés para recibir notificaciones instantáneas
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMatchType('emergency');
                setSeverity('critical');
                setName('Alerta de Emergencia');
              }}
              className="px-2.5 py-1 rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-red-500 dark:hover:border-[#f87171] transition-colors"
            >
              Preset: Emergencias
            </button>
            <button
              type="button"
              onClick={() => {
                setMatchType('encrypted');
                setSeverity('high');
                setName('Detección de Cifrado');
              }}
              className="px-2.5 py-1 rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-amber-500 dark:hover:border-[#fbbf24] transition-colors"
            >
              Preset: Cifrado
            </button>
            <button
              type="button"
              onClick={() => {
                setMatchType('talkgroup');
                setPattern('16001');
                setSeverity('high');
                setName('TG Prioritario 16001');
              }}
              className="px-2.5 py-1 rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-sky-500 dark:hover:border-[#38bdf8] transition-colors"
            >
              Preset: TG 16001
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nombre de la regla
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Canal Despacho Bomberos"
                className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Condición
                </label>
                <select
                  value={matchType}
                  onChange={(e) => setMatchType(e.target.value as AlertMatchType)}
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  {(Object.keys(MATCH_TYPE_LABELS) as AlertMatchType[]).map((k) => (
                    <option key={k} value={k}>
                      {MATCH_TYPE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Severidad
                </label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as AlertSeverity)}
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="critical">Crítica</option>
                  <option value="high">Alta</option>
                  <option value="info">Informativa</option>
                </select>
              </div>
            </div>

            {needsPattern && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Valor o patrón a vigilar
                </label>
                <input
                  type="text"
                  required
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                  placeholder={
                    matchType === 'frequency'
                      ? 'Ej. 460.125'
                      : matchType === 'radio'
                      ? 'Ej. 410220'
                      : matchType === 'nac_cc'
                      ? 'Ej. 293 o 4'
                      : 'Ej. 16001 o Bomberos'
                  }
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sistema objetivo
              </label>
              <select
                value={systemId}
                onChange={(e) => setSystemId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="__all__">Todos los sistemas (locales y remotos)</option>
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.source === 'remote' ? 'Remoto' : 'Local'})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sound}
                  onChange={(e) => setSound(e.target.checked)}
                  className="accent-sky-600 dark:accent-[#38bdf8]"
                />
                <span>Alerta sonora</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={desktopNotify}
                  onChange={(e) => requestDesktopPerm(e.target.checked)}
                  className="accent-sky-600 dark:accent-[#38bdf8]"
                />
                <span>Notificación de escritorio</span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-sm transition-colors disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>Crear regla de alerta</span>
          </button>
        </form>

        <div className="xl:col-span-7 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Reglas configuradas ({rules.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Activa, silencia o elimina señales vigiladas
              </p>
            </div>
            <Bell className="w-4 h-4 text-amber-500 dark:text-[#fbbf24]" />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
            {rules.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No hay reglas configuradas todavía. Crea una regla desde el formulario izquierdo.
              </div>
            ) : (
              rules.map((rule) => (
                <div
                  key={rule.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/35"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span
                        className={`font-semibold ${
                          rule.enabled
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-slate-400 dark:text-slate-500 line-through'
                        }`}
                      >
                        {rule.name}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500 text-xs" aria-hidden="true">·</span>
                      <span
                        className={`text-xs font-medium ${
                          rule.severity === 'critical'
                            ? 'text-red-600 dark:text-[#f87171]'
                            : rule.severity === 'high'
                            ? 'text-amber-600 dark:text-[#fbbf24]'
                            : 'text-sky-600 dark:text-[#38bdf8]'
                        }`}
                      >
                        {SEVERITY_LABELS[rule.severity]}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                      <span className="font-sans">{MATCH_TYPE_LABELS[rule.matchType]}</span>
                      {rule.pattern && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-cyan-700 dark:text-[#22d3ee]">
                            {rule.pattern}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{rule.hitCount} detecciones</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleRule(rule, 'sound')}
                      className={`p-2 rounded-lg border text-xs transition-colors ${
                        rule.sound
                          ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-sky-600 dark:text-[#38bdf8]'
                          : 'border-slate-200 dark:border-slate-800 bg-transparent text-slate-400 dark:text-slate-500'
                      }`}
                      title={rule.sound ? 'Silenciar regla' : 'Activar sonido'}
                    >
                      {rule.sound ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleRule(rule, 'enabled')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        rule.enabled
                          ? 'bg-emerald-50 dark:bg-[#4ade80]/15 border-emerald-200 dark:border-[#4ade80]/40 text-emerald-700 dark:text-[#4ade80]'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {rule.enabled ? 'Activa' : 'Pausada'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteRule(rule.id)}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-[#f87171] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      title="Eliminar regla"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Historial de alertas disparadas ({alertEvents.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Señales capturadas que coincidieron con tus reglas configuradas
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 mr-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnread}
                onChange={(e) => setOnlyUnread(e.target.checked)}
                className="accent-sky-600 dark:accent-[#38bdf8]"
              />
              <span>Solo sin leer</span>
            </label>
            <button
              type="button"
              onClick={onAckAllAlerts}
              disabled={alertEvents.every((a) => a.acknowledged)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-40"
            >
              <CheckCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              <span>Marcar todas leídas</span>
            </button>
            <button
              type="button"
              onClick={onClearAlertEvents}
              disabled={alertEvents.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-red-600 dark:text-[#f87171] hover:border-red-300 dark:hover:border-[#f87171]/50 disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpiar</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
          {displayedEvents.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No hay alertas disparadas en el historial.
            </div>
          ) : (
            displayedEvents.map((ev) => (
              <div
                key={ev.id}
                className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 ${
                  ev.acknowledged
                    ? 'opacity-65'
                    : 'bg-sky-50/40 dark:bg-[#0f172a]/35'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        ev.severity === 'critical'
                          ? 'text-red-600 dark:text-[#f87171]'
                          : ev.severity === 'high'
                          ? 'text-amber-600 dark:text-[#fbbf24]'
                          : 'text-sky-600 dark:text-[#38bdf8]'
                      }`}
                    >
                      {SEVERITY_LABELS[ev.severity]}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {ev.ruleName}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: ev.systemColor }}
                      />
                      {ev.systemName}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {new Date(ev.triggeredAt).toLocaleTimeString('es-ES', {
                        hour12: false,
                      })}
                    </span>
                  </div>

                  <div className="text-xs font-mono text-cyan-700 dark:text-[#22d3ee]">
                    {ev.matchSummary}
                    {ev.transmission.frequency
                      ? ` · ${ev.transmission.frequency} MHz`
                      : ''}
                  </div>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-3xl">
                    {ev.transmission.raw}
                  </div>
                </div>

                {!ev.acknowledged && (
                  <button
                    type="button"
                    onClick={() => onAckAlert(ev.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 hover:border-emerald-500 dark:hover:border-[#4ade80] shrink-0"
                  >
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                    <span>Marcar leída</span>
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
