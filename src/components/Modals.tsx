import { useState, type FormEvent } from 'react';
import { FolderOpen, Globe, X } from 'lucide-react';
import {
  SYSTEM_COLOR_PALETTE,
  type DSDSystem,
  type FreqEntry,
  type KnownFileName,
  type P25Entry,
  type RemoteTransportProtocol,
  type SimpleEntry,
  type SiteEntry,
} from '../types/dsdplus.ts';
import { buildLineFromFields, parseChannelActivity } from '../utils/dsdParser.ts';
import { isFileSystemAccessSupported } from '../utils/fsAccess.ts';

interface ConnectSystemModalProps {
  open: boolean;
  staticMode: boolean;
  defaultColor: string;
  defaultTcpPort?: number;
  onClose: () => void;
  onConnectLocal: (name: string, color: string) => Promise<void>;
  onConnectRemote: (input: {
    name: string;
    location: string;
    defaultProtocol: string;
    color: string;
    transportProtocol: RemoteTransportProtocol;
    host: string;
    port: number;
  }) => Promise<void>;
}

function getInitialTransport(): RemoteTransportProtocol {
  if (typeof window !== 'undefined' && window.location.protocol === 'http:') {
    return 'http';
  }
  return 'https';
}

function getInitialHost(): string {
  if (typeof window !== 'undefined' && window.location.hostname) {
    return window.location.hostname;
  }
  return '127.0.0.1';
}

function getDefaultPortForTransport(
  proto: RemoteTransportProtocol,
  tcpPort: number
): string {
  if (proto === 'tcp') return String(tcpPort);
  if (proto === 'http') {
    if (
      typeof window !== 'undefined' &&
      window.location.protocol === 'http:' &&
      window.location.port
    ) {
      return window.location.port;
    }
    return '3000';
  }
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    window.location.port
  ) {
    return window.location.port;
  }
  return '443';
}

export function ConnectSystemModal({
  open,
  staticMode,
  defaultColor,
  defaultTcpPort = 20001,
  onClose,
  onConnectLocal,
  onConnectRemote,
}: ConnectSystemModalProps) {
  const initialTransport = getInitialTransport();
  const [mode, setMode] = useState<'local' | 'remote'>('local');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [protocol, setProtocol] = useState('Auto');
  const [transportProtocol, setTransportProtocol] =
    useState<RemoteTransportProtocol>(initialTransport);
  const [host, setHost] = useState<string>(getInitialHost);
  const [port, setPort] = useState<string>(() =>
    getDefaultPortForTransport(initialTransport, defaultTcpPort)
  );
  const [portTouched, setPortTouched] = useState(false);
  const [color, setColor] = useState(defaultColor);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const fsSupported = isFileSystemAccessSupported();
  const parsedPort = Number(port);
  const portValid =
    Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535;
  const hostClean = host.trim();
  const hostValid =
    hostClean.length > 0 && /^[a-zA-Z0-9._:\-\[\]]{1,120}$/.test(hostClean);

  function handleSelectTransport(next: RemoteTransportProtocol) {
    setTransportProtocol(next);
    if (!portTouched) {
      setPort(getDefaultPortForTransport(next, defaultTcpPort));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'remote' && (!hostValid || !portValid)) return;
    setBusy(true);
    try {
      if (mode === 'local') {
        await onConnectLocal(name.trim(), color);
      } else {
        await onConnectRemote({
          name: name.trim() || 'Nodo Remoto',
          location: location.trim() || 'Estación remota',
          defaultProtocol: protocol,
          color,
          transportProtocol,
          host: hostClean,
          port: parsedPort,
        });
      }
      setName('');
      setLocation('');
      setPortTouched(false);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const endpointPreview =
    transportProtocol === 'tcp'
      ? `tcp://${hostClean || 'host'}:${port || defaultTcpPort}`
      : `${transportProtocol}://${hostClean || 'host'}${
          (transportProtocol === 'https' && port === '443') ||
          (transportProtocol === 'http' && port === '80')
            ? ''
            : `:${port || '3000'}`
        }/api/ingest/<nodeId>`;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Conectar sistema DSDPlus
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 bg-slate-100 dark:bg-[#0f172a] p-1 rounded-lg border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-medium transition-colors ${
              mode === 'local'
                ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            <span>Carpeta Local</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('remote')}
            className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-medium transition-colors ${
              mode === 'remote'
                ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>Nodo Remoto</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nombre del sistema
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                mode === 'local' ? 'Ej. P25 Principal (opcional)' : 'Ej. Receptor Remoto 1'
              }
              required={mode === 'remote'}
              className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
            />
          </div>

          {mode === 'remote' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Protocolo de transporte
                </label>
                <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-[#0f172a] p-1 rounded-lg border border-slate-200 dark:border-slate-700">
                  {(['https', 'http', 'tcp'] as RemoteTransportProtocol[]).map((tp) => (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => handleSelectTransport(tp)}
                      className={`py-1.5 rounded-md text-xs font-mono font-semibold uppercase transition-colors ${
                        transportProtocol === tp
                          ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a]'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tp}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Dirección IP / Host
                  </label>
                  <input
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="Ej. 192.168.1.50 o radio.midominio.com"
                    className={`w-full bg-slate-50 dark:bg-[#0f172a] border rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none ${
                      hostValid
                        ? 'border-slate-200 dark:border-slate-700 focus:border-sky-500 dark:focus:border-[#38bdf8]'
                        : 'border-red-400 dark:border-[#f87171]'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Puerto
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    required
                    value={port}
                    onChange={(e) => {
                      setPortTouched(true);
                      setPort(e.target.value);
                    }}
                    placeholder="20001"
                    className={`w-full bg-slate-50 dark:bg-[#0f172a] border rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none ${
                      portValid
                        ? 'border-slate-200 dark:border-slate-700 focus:border-sky-500 dark:focus:border-[#38bdf8]'
                        : 'border-red-400 dark:border-[#f87171]'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ubicación
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Ej. Cerro Sur"
                    className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Protocolo DSDPlus
                  </label>
                  <select
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="Auto">Detección automática</option>
                    <option value="P25">P25</option>
                    <option value="DMR">DMR</option>
                    <option value="NXDN">NXDN</option>
                    <option value="ProVoice">ProVoice</option>
                    <option value="EDACS">EDACS</option>
                    <option value="D-Star">D-Star</option>
                    <option value="YSF">YSF</option>
                    <option value="TETRA">TETRA</option>
                  </select>
                </div>
              </div>

              <div className="rounded-lg bg-slate-100 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-800 px-3 py-2 text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                Endpoint: <span className="text-sky-700 dark:text-[#38bdf8]">{endpointPreview}</span>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Color identificador
            </label>
            <div className="flex flex-wrap gap-2">
              {SYSTEM_COLOR_PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-7 h-7 rounded-full border-2 transition-transform ${
                    color === c
                      ? 'border-slate-900 dark:border-white scale-110'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {mode === 'local' ? (
            <div className="rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {fsSupported
                ? 'Se abrirá el selector de carpetas del navegador para detectar automáticamente el protocolo y leer los archivos .event, .radios y .groups de DSDPlus.'
                : 'Tu navegador no soporta File System Access API (usa Chrome o Edge de escritorio), o utiliza el modo Nodo Remoto.'}
            </div>
          ) : (
            <div className="rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {staticMode
                ? `Modo sin servidor local: si ${transportProtocol.toUpperCase()} apunta a un servidor Node.js externo activo se vinculará en vivo; si no, el nodo y su script conector se guardarán localmente en este navegador.`
                : `Se creará un nodo remoto configurado para ${transportProtocol.toUpperCase()} en ${
                    hostClean || 'este servidor'
                  }:${port || defaultTcpPort} con token seguro y script conector listo para descargar.`}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                busy ||
                (mode === 'local' && !fsSupported) ||
                (mode === 'remote' && (!hostValid || !portValid))
              }
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-xs disabled:opacity-40"
            >
              {mode === 'local' ? 'Elegir carpeta y conectar' : 'Crear nodo remoto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ManageSystemsModalProps {
  open: boolean;
  systems: DSDSystem[];
  onClose: () => void;
  onRenameSystem: (sysId: string, newName: string) => void;
  onRemoveSystem: (sysId: string) => void;
  onOpenConnect: () => void;
}

export function ManageSystemsModal({
  open,
  systems,
  onClose,
  onRenameSystem,
  onRemoveSystem,
  onOpenConnect,
}: ManageSystemsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Gestionar sistemas
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2 max-h-80 overflow-y-auto">
          {systems.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              Sin sistemas activos.
            </p>
          ) : (
            systems.map((sys) => (
              <div
                key={sys.id}
                className="flex flex-wrap items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800"
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: sys.color }}
                />
                <input
                  type="text"
                  defaultValue={sys.name}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v && v !== sys.name) onRenameSystem(sys.id, v);
                  }}
                  className="flex-1 min-w-[140px] bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                />
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-[#a78bfa] border border-violet-200 dark:border-violet-500/30">
                  {sys.detectedProtocol || 'Sin señal'}
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {sys.source === 'remote'
                    ? `${(sys.transportProtocol || 'https').toUpperCase()}${
                        sys.remotePort ? `:${sys.remotePort}` : ''
                      }`
                    : 'Local'}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveSystem(sys.id)}
                  className="px-2.5 py-1 rounded text-xs text-red-600 dark:text-[#f87171] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Desconectar
                </button>
              </div>
            ))
          )}
        </div>

        <div className="flex justify-between pt-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenConnect();
            }}
            className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8]"
          >
            Añadir otro
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold text-xs"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

const MODAL_SCHEMA: Record<
  KnownFileName,
  { key: string; label: string; placeholder: string; required?: boolean }[]
> = {
  'DSDPlus.radios': [
    { key: 'id', label: 'RID', placeholder: '1234567', required: true },
    { key: 'alias', label: 'Alias', placeholder: 'Unidad 5' },
  ],
  'DSDPlus.groups': [
    { key: 'id', label: 'TGID', placeholder: '16001', required: true },
    { key: 'alias', label: 'Alias', placeholder: 'Despacho 1' },
  ],
  'DSDPlus.networks': [
    { key: 'id', label: 'ID de red', placeholder: 'BEE00', required: true },
    { key: 'alias', label: 'Nombre', placeholder: 'Sistema Regional' },
  ],
  'DSDPlus.frequencies': [
    { key: 'site', label: 'Sitio', placeholder: '1', required: true },
    { key: 'lcn', label: 'LCN', placeholder: '42' },
    { key: 'freq', label: 'Frecuencia (MHz)', placeholder: '851.0375' },
    { key: 'extra', label: 'Extra', placeholder: '' },
  ],
  'DSDPlus.P25data': [
    { key: 'site', label: 'Sitio', placeholder: '1', required: true },
    { key: 'rfss', label: 'RFSS', placeholder: '1' },
    { key: 'sysid', label: 'SysID', placeholder: '1A2' },
    { key: 'nac', label: 'NAC', placeholder: '1A2' },
    { key: 'wacn', label: 'WACN', placeholder: 'BEE00' },
    { key: 'extra', label: 'Extra', placeholder: '' },
  ],
  'DSDPlus.siteLoader': [
    { key: 'siteName', label: 'Nombre del sitio', placeholder: 'Sitio 1', required: true },
    { key: 'protocol', label: 'Protocolo', placeholder: 'P25' },
    { key: 'site', label: 'Site ID', placeholder: '1' },
    { key: 'freqs', label: 'Frecuencias (coma)', placeholder: '851.0375, 851.2875' },
  ],
};

export interface EntryModalContext {
  mode: 'add' | 'edit';
  fileName: KnownFileName;
  sys: DSDSystem;
  editIdx?: number;
}

interface EntryModalProps {
  context: EntryModalContext | null;
  localSystems: DSDSystem[];
  onClose: () => void;
  onSave: (
    sys: DSDSystem,
    fileName: KnownFileName,
    fields: Record<string, string>,
    editIdx?: number
  ) => void;
}

export function EntryModal({
  context,
  localSystems,
  onClose,
  onSave,
}: EntryModalProps) {
  const [targetSysId, setTargetSysId] = useState<string>(context?.sys.id || '');
  const [fields, setFields] = useState<Record<string, string>>((): Record<string, string> => {
    if (!context || context.mode === 'add') return {};
    const fileData = context.sys.files[context.fileName];
    const entry = fileData?.parsed.find((e) => e.idx === context.editIdx);
    if (!entry || entry.isComment) return {};
    if (context.fileName === 'DSDPlus.frequencies') {
      const fe = entry as FreqEntry;
      return {
        site: fe.site || '',
        lcn: fe.lcn || '',
        freq: fe.freq || '',
        extra: fe.extra || '',
      };
    }
    if (context.fileName === 'DSDPlus.P25data') {
      const pe = entry as P25Entry;
      return {
        site: pe.site || '',
        rfss: pe.rfss || '',
        sysid: pe.sysid || '',
        nac: pe.nac || '',
        wacn: pe.wacn || '',
        extra: pe.extra || '',
      };
    }
    if (context.fileName === 'DSDPlus.siteLoader') {
      const se = entry as SiteEntry;
      return {
        siteName: se.siteName || '',
        protocol: se.protocol || '',
        site: se.site || '',
        freqs: (se.freqs || []).join(', '),
      };
    }
    const simple = entry as SimpleEntry;
    return { id: simple.id || '', alias: simple.alias || '' };
  });

  if (!context) return null;
  const schema = MODAL_SCHEMA[context.fileName];
  const activeSys =
    localSystems.find((s) => s.id === (targetSysId || context.sys.id)) || context.sys;
  const preview = buildLineFromFields(
    context.fileName,
    fields,
    activeSys.files[context.fileName]
  );

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onSave(activeSys, context!.fileName, fields, context!.editIdx);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {context.mode === 'add' ? 'Agregar entrada' : 'Editar entrada'} ·{' '}
            {context.fileName}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {context.mode === 'add' && localSystems.length > 1 && (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Sistema destino
            </label>
            <select
              value={activeSys.id}
              onChange={(e) => setTargetSysId(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              {localSystems.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-3">
          {schema.map((f) => (
            <div key={f.key}>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {f.label}
                {f.required && <span className="text-red-600 dark:text-[#f87171] ml-1">*</span>}
              </label>
              <input
                type="text"
                required={f.required}
                value={fields[f.key] || ''}
                onChange={(e) =>
                  setFields((prev) => ({ ...prev, [f.key]: e.target.value }))
                }
                placeholder={f.placeholder}
                className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
              />
            </div>
          ))}
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-800 p-3 font-mono text-xs">
          <div className="text-slate-500 dark:text-slate-400 mb-1">Vista previa de línea:</div>
          <div className="text-slate-900 dark:text-slate-100 break-all">{preview || '(vacío)'}</div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold text-xs"
          >
            Guardar en tabla
          </button>
        </div>
      </form>
    </div>
  );
}

interface DiagnosticModalProps {
  open: boolean;
  systems: DSDSystem[];
  onClose: () => void;
}

export function DiagnosticModal({ open, systems, onClose }: DiagnosticModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[85vh] overflow-y-auto rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Diagnóstico de analizador DSDPlus
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {systems.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
            No hay sistemas conectados para diagnosticar.
          </p>
        ) : (
          <div className="space-y-4">
            {systems.map((sys) => {
              const last30 = sys.rawLogLines.slice(-30).reverse();
              let matched = 0;
              const rows = last30.map((line) => {
                const p = parseChannelActivity(line);
                const ok = Boolean(p.talkgroup || p.radio || p.target || p.frequency);
                if (ok) matched++;
                return { line, p, ok };
              });

              return (
                <div
                  key={sys.id}
                  className="rounded-xl bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: sys.color }}
                      />
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {sys.name}
                      </span>
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-[#a78bfa] border border-violet-200 dark:border-violet-500/30">
                        {sys.detectedProtocols && sys.detectedProtocols.length > 1
                          ? sys.detectedProtocols.join(' / ')
                          : sys.detectedProtocol || 'Sin protocolo'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        ({sys.source === 'remote' ? 'Nodo remoto' : 'Carpeta local'})
                      </span>
                    </div>
                    <div className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Líneas: {sys.rawLogLines.length} · Match últimas 30: {matched}/
                      {last30.length}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-800 rounded-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-900 font-mono text-[11px]">
                    {rows.length === 0 ? (
                      <div className="p-4 text-slate-400 dark:text-slate-500 text-center">
                        Sin líneas
                      </div>
                    ) : (
                      rows.map((r, idx) => (
                        <div
                          key={idx}
                          className="px-3 py-1.5 flex items-start justify-between gap-3"
                        >
                          <span
                            className={
                              r.ok
                                ? 'text-slate-800 dark:text-slate-200 break-all'
                                : 'text-slate-400 dark:text-slate-500 break-all'
                            }
                          >
                            {r.line}
                          </span>
                          <span
                            className={`shrink-0 ${
                              r.ok
                                ? 'text-emerald-600 dark:text-[#4ade80]'
                                : 'text-slate-400 dark:text-slate-600'
                            }`}
                          >
                            {r.ok
                              ? [
                                  r.p.talkgroup ? `TG=${r.p.talkgroup.value}` : '',
                                  r.p.radio ? `RID=${r.p.radio.value}` : '',
                                  r.p.frequency ? `${r.p.frequency}MHz` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' ')
                              : 'Sin TG/RID'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
