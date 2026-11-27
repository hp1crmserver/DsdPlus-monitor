import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  Globe,
  Plus,
  Send,
  Terminal,
  Trash2,
} from 'lucide-react';
import { SYSTEM_COLOR_PALETTE, type RemoteNodeInfo } from '../types/dsdplus.ts';

interface RemoteMonitoringViewProps {
  nodes: RemoteNodeInfo[];
  staticMode: boolean;
  recentCreatedToken: { nodeId: string; token: string } | null;
  onCreateNode: (input: {
    name: string;
    location: string;
    defaultProtocol: string;
    color: string;
  }) => Promise<void>;
  onDeleteNode: (nodeId: string) => Promise<void>;
  onSendTestSignal: (
    nodeId: string,
    preset: 'mixed' | 'emergency' | 'encrypted'
  ) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export function RemoteMonitoringView({
  nodes,
  staticMode,
  recentCreatedToken,
  onCreateNode,
  onDeleteNode,
  onSendTestSignal,
  onNotify,
}: RemoteMonitoringViewProps) {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [defaultProtocol, setDefaultProtocol] = useState('P25');
  const [color, setColor] = useState(SYSTEM_COLOR_PALETTE[0]);
  const [creating, setCreating] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [scriptLang, setScriptLang] = useState<'powershell' | 'python'>('powershell');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://tu-servidor.app';

  const activeScriptNode =
    nodes.find((n) => n.id === (selectedNodeId || recentCreatedToken?.nodeId)) ||
    nodes[0] ||
    null;

  const tokenForScript =
    activeScriptNode && recentCreatedToken?.nodeId === activeScriptNode.id
      ? recentCreatedToken.token
      : 'PEGAR_TOKEN_DEL_NODO';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      await onCreateNode({
        name: name.trim(),
        location: location.trim() || 'Estación remota',
        defaultProtocol,
        color,
      });
      setName('');
      setLocation('');
    } finally {
      setCreating(false);
    }
  }

  function buildPowershellScript(nodeId: string, token: string): string {
    return `# DSDPlus Remote Feeder (Windows PowerShell)
$NodeId = "${nodeId}"
$IngestUrl = "${origin}/api/ingest/$NodeId"
$Token = "${token}"
$DsdFolder = "C:\\DSDPlus" # Ruta donde DSDPlus escribe los archivos .event

$Headers = @{
  "Authorization" = "Bearer $Token"
  "Content-Type"  = "application/json"
}

Write-Host "Monitoreando archivos .event en $DsdFolder -> $IngestUrl"
$Offsets = @{}

while ($true) {
  $EventFiles = Get-ChildItem -Path $DsdFolder -Filter "*.event" -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -notmatch "\\.bak$" } |
                Sort-Object LastWriteTime -Descending | Select-Object -First 1

  foreach ($f in $EventFiles) {
    if (-not $Offsets.ContainsKey($f.FullName)) { $Offsets[$f.FullName] = $f.Length }
    if ($f.Length -gt $Offsets[$f.FullName]) {
      $fs = [System.IO.File]::Open($f.FullName, 'Open', 'Read', 'ReadWrite')
      $fs.Seek($Offsets[$f.FullName], 'Begin') | Out-Null
      $sr = New-Object System.IO.StreamReader($fs)
      $newText = $sr.ReadToEnd()
      $Offsets[$f.FullName] = $fs.Position
      $sr.Close(); $fs.Close()

      $lines = $newText -split "\`r?\`n" | Where-Object { $_.Trim() -ne "" }
      if ($lines.Count -gt 0) {
        $payload = @{ lines = @($lines); sourceFile = $f.Name } | ConvertTo-Json -Compress
        try {
          Invoke-RestMethod -Uri $IngestUrl -Method Post -Headers $Headers -Body $payload | Out-Null
          Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Enviadas $($lines.Count) lineas"
        } catch {
          Write-Warning "Error enviando datos: $_"
        }
      }
    }
  }
  Start-Sleep -Milliseconds 750
}`;
  }

  function buildPythonScript(nodeId: string, token: string): string {
    return `# DSDPlus Remote Feeder (Python 3)
import glob, json, os, time, urllib.request

NODE_ID = "${nodeId}"
INGEST_URL = f"${origin}/api/ingest/{NODE_ID}"
TOKEN = "${token}"
DSD_FOLDER = r"C:\\DSDPlus"  # Ajusta la ruta a tu carpeta DSDPlus

offsets = {}
print(f"Observando {DSD_FOLDER} -> {INGEST_URL}")

while True:
    files = [f for f in glob.glob(os.path.join(DSD_FOLDER, "*.event")) if not f.endswith(".bak")]
    files.sort(key=os.path.getmtime, reverse=True)
    for path in files[:1]:
        size = os.path.getsize(path)
        if path not in offsets:
            offsets[path] = size
        if size > offsets[path]:
            with open(path, "r", encoding="utf-8", errors="ignore") as fp:
                fp.seek(offsets[path])
                chunk = fp.read()
                offsets[path] = fp.tell()
            lines = [ln.strip() for ln in chunk.splitlines() if ln.strip()]
            if lines:
                req = urllib.request.Request(
                    INGEST_URL,
                    data=json.dumps({"lines": lines, "sourceFile": os.path.basename(path)}).encode(),
                    headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
                    method="POST",
                )
                try:
                    with urllib.request.urlopen(req, timeout=5):
                        print(f"Enviadas {len(lines)} líneas de {os.path.basename(path)}")
                except Exception as exc:
                    print("Error:", exc)
    time.sleep(0.75)`;
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      onNotify('Copiado al portapapeles', 'success');
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onNotify('No se pudo copiar automáticamente', 'error');
    }
  }

  function downloadScript(filename: string, content: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const now = Date.now();

  return (
    <div className="space-y-6">
      {staticMode && (
        <div className="rounded-xl bg-amber-50 dark:bg-[#1e293b] border border-amber-300 dark:border-[#fbbf24]/50 p-4 text-xs text-amber-900 dark:text-slate-200 leading-relaxed">
          Esta instancia está corriendo en modo estático sin servidor Node.js (por ejemplo, GitHub Pages). El monitoreo de carpetas locales de DSDPlus funciona completamente en este navegador; para recibir ingesta remota vía WebSocket/HTTP, ejecuta el servidor incluido con <code className="font-mono font-semibold">npm start</code> o mediante Docker.
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-5 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5 space-y-4"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Registrar nodo remoto DSDPlus
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recibe telemetría desde receptores SDR ubicados en otras computadoras o sitios
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nombre de la estación / receptor
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Repetidor Cerro Norte"
                className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ubicación
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ej. Sitio A · VHF/UHF"
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Protocolo principal
                </label>
                <select
                  value={defaultProtocol}
                  onChange={(e) => setDefaultProtocol(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="P25">P25</option>
                  <option value="DMR">DMR</option>
                  <option value="NXDN">NXDN</option>
                  <option value="ProVoice">ProVoice</option>
                  <option value="EDACS">EDACS</option>
                </select>
              </div>
            </div>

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
                    aria-label={`Color ${c}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={creating || staticMode}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-sm transition-colors disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>Crear nodo y generar token</span>
          </button>

          {recentCreatedToken && (
            <div className="rounded-lg bg-emerald-50 dark:bg-[#0b1220] border border-emerald-300 dark:border-[#4ade80]/50 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-emerald-700 dark:text-[#4ade80]">
                Token de ingesta generado (guárdalo ahora)
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono text-slate-900 dark:text-slate-100 break-all bg-white dark:bg-[#0f172a] px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800">
                  {recentCreatedToken.token}
                </code>
                <button
                  type="button"
                  onClick={() => copyText('new-token', recentCreatedToken.token)}
                  className="p-2 rounded bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white"
                  title="Copiar token"
                >
                  {copiedId === 'new-token' ? (
                    <Check className="w-4 h-4 text-emerald-600 dark:text-[#4ade80]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          )}
        </form>

        <div className="xl:col-span-7 rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nodos remotos activos ({nodes.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Estado de ingesta en tiempo real vía API / WebSocket
              </p>
            </div>
            <Globe className="w-4 h-4 text-cyan-600 dark:text-[#22d3ee]" />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[440px] overflow-y-auto">
            {nodes.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Aún no hay nodos remotos registrados. Crea uno para obtener su endpoint y script
                conector.
              </div>
            ) : (
              nodes.map((node) => {
                const isOnline = node.lastSeenAt !== null && now - node.lastSeenAt < 60000;
                return (
                  <div
                    key={node.id}
                    className="px-5 py-4 space-y-3 hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: node.color }}
                        />
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {node.name}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500 text-xs" aria-hidden="true">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {node.location}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`font-medium ${
                            isOnline
                              ? 'text-emerald-600 dark:text-[#4ade80]'
                              : node.lastSeenAt
                              ? 'text-amber-600 dark:text-[#fbbf24]'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {isOnline
                            ? 'En línea'
                            : node.lastSeenAt
                            ? 'En espera'
                            : 'Sin conexión'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          className="px-2.5 py-1 rounded bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8]"
                        >
                          Ver script
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNode(node.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-[#f87171] hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Eliminar nodo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      <span>ID: {node.id}</span>
                      <span>Eventos: {node.totalEvents}</span>
                      <span>Token: {node.tokenPreview}</span>
                      {node.activeFrequency && (
                        <span className="text-sky-700 dark:text-[#38bdf8]">
                          Freq: {node.activeFrequency} MHz
                        </span>
                      )}
                      <span>
                        Última señal:{' '}
                        {node.lastSeenAt
                          ? new Date(node.lastSeenAt).toLocaleTimeString('es-ES', {
                              hour12: false,
                            })
                          : '—'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Prueba de ingesta:
                      </span>
                      <button
                        type="button"
                        onClick={() => onSendTestSignal(node.id, 'mixed')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8]"
                      >
                        <Send className="w-3 h-3 text-sky-600 dark:text-[#38bdf8]" />
                        <span>Ráfaga DMR/P25</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSendTestSignal(node.id, 'emergency')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-red-600 dark:text-[#f87171] hover:border-red-400 dark:hover:border-[#f87171]"
                      >
                        <Send className="w-3 h-3" />
                        <span>Señal Emergencia</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSendTestSignal(node.id, 'encrypted')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-amber-600 dark:text-[#fbbf24] hover:border-amber-400 dark:hover:border-[#fbbf24]"
                      >
                        <Send className="w-3 h-3" />
                        <span>Tráfico AES-256</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {activeScriptNode && (
        <div className="rounded-xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Terminal className="w-4 h-4 text-sky-600 dark:text-[#38bdf8]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Agente remoto para {activeScriptNode.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ejecuta este script en la PC Windows donde corre DSDPlus para transmitir los
                  archivos .event en tiempo real
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#0f172a] p-1 rounded-lg border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setScriptLang('powershell')}
                  className={`px-3 py-1 rounded-md text-xs font-medium ${
                    scriptLang === 'powershell'
                      ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  PowerShell (.ps1)
                </button>
                <button
                  type="button"
                  onClick={() => setScriptLang('python')}
                  className={`px-3 py-1 rounded-md text-xs font-medium ${
                    scriptLang === 'python'
                      ? 'bg-sky-600 dark:bg-[#38bdf8] text-white dark:text-[#0f172a] font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Python (.py)
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  copyText(
                    'script',
                    scriptLang === 'powershell'
                      ? buildPowershellScript(activeScriptNode.id, tokenForScript)
                      : buildPythonScript(activeScriptNode.id, tokenForScript)
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-[#38bdf8]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadScript(
                    scriptLang === 'powershell'
                      ? `dsdplus-feeder-${activeScriptNode.id}.ps1`
                      : `dsdplus-feeder-${activeScriptNode.id}.py`,
                    scriptLang === 'powershell'
                      ? buildPowershellScript(activeScriptNode.id, tokenForScript)
                      : buildPythonScript(activeScriptNode.id, tokenForScript)
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-xs"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar</span>
              </button>
            </div>
          </div>

          <pre className="bg-slate-900 dark:bg-[#0b1220] border border-slate-800 rounded-lg p-4 text-xs font-mono text-slate-100 overflow-x-auto max-h-80 leading-relaxed">
            {scriptLang === 'powershell'
              ? buildPowershellScript(activeScriptNode.id, tokenForScript)
              : buildPythonScript(activeScriptNode.id, tokenForScript)}
          </pre>
        </div>
      )}
    </div>
  );
}
