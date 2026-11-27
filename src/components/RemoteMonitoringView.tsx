import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  Globe,
  Plus,
  Radio,
  Send,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  SYSTEM_COLOR_PALETTE,
  type RemoteNodeInfo,
  type RemoteTransportProtocol,
} from '../types/dsdplus.ts';

interface RemoteMonitoringViewProps {
  nodes: RemoteNodeInfo[];
  staticMode: boolean;
  externalServerUrl: string;
  defaultTcpPort?: number;
  recentCreatedToken: { nodeId: string; token: string } | null;
  onConnectExternalServer: (url: string) => Promise<boolean>;
  onCreateNode: (input: {
    name: string;
    location: string;
    defaultProtocol: string;
    color: string;
    transportProtocol: RemoteTransportProtocol;
    host: string;
    port: number;
  }) => Promise<void>;
  onDeleteNode: (nodeId: string) => Promise<void>;
  onSendTestSignal: (
    nodeId: string,
    preset: 'mixed' | 'emergency' | 'encrypted'
  ) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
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

function getDefaultPort(proto: RemoteTransportProtocol, tcpPort: number): string {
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

function formatNodeEndpoint(node: RemoteNodeInfo, fallbackHost: string, tcpPort: number): string {
  const tp = node.transportProtocol || 'https';
  const host = node.host || fallbackHost;
  const port =
    node.port || (tp === 'tcp' ? tcpPort : tp === 'http' ? 3000 : 443);
  if (tp === 'tcp') {
    return `tcp://${host}:${port}`;
  }
  const omitPort = (tp === 'https' && port === 443) || (tp === 'http' && port === 80);
  return `${tp}://${host}${omitPort ? '' : `:${port}`}`;
}

export function RemoteMonitoringView({
  nodes,
  staticMode,
  externalServerUrl,
  defaultTcpPort = 20001,
  recentCreatedToken,
  onConnectExternalServer,
  onCreateNode,
  onDeleteNode,
  onSendTestSignal,
  onNotify,
}: RemoteMonitoringViewProps) {
  const initialTransport = getInitialTransport();
  const [serverUrlInput, setServerUrlInput] = useState(
    externalServerUrl || 'http://127.0.0.1:3000'
  );
  const [connectingServer, setConnectingServer] = useState(false);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [defaultProtocol, setDefaultProtocol] = useState('Auto');
  const [transportProtocol, setTransportProtocol] =
    useState<RemoteTransportProtocol>(initialTransport);
  const [host, setHost] = useState<string>(getInitialHost);
  const [port, setPort] = useState<string>(() =>
    getDefaultPort(initialTransport, defaultTcpPort)
  );
  const [portTouched, setPortTouched] = useState(false);
  const [color, setColor] = useState(SYSTEM_COLOR_PALETTE[0]);
  const [creating, setCreating] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [scriptLang, setScriptLang] = useState<'powershell' | 'python'>('powershell');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fallbackHost = getInitialHost();
  const parsedPort = Number(port);
  const portValid =
    Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535;
  const hostClean = host.trim();
  const hostValid =
    hostClean.length > 0 && /^[a-zA-Z0-9._:\-\[\]]{1,120}$/.test(hostClean);

  const activeScriptNode =
    nodes.find((n) => n.id === (selectedNodeId || recentCreatedToken?.nodeId)) ||
    nodes[0] ||
    null;

  const tokenForScript =
    activeScriptNode && recentCreatedToken?.nodeId === activeScriptNode.id
      ? recentCreatedToken.token
      : 'PEGAR_TOKEN_DEL_NODO';

  function handleSelectTransport(next: RemoteTransportProtocol) {
    setTransportProtocol(next);
    if (!portTouched) {
      setPort(getDefaultPort(next, defaultTcpPort));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !hostValid || !portValid) return;
    setCreating(true);
    try {
      await onCreateNode({
        name: name.trim(),
        location: location.trim() || 'Estación remota',
        defaultProtocol,
        color,
        transportProtocol,
        host: hostClean,
        port: parsedPort,
      });
      setName('');
      setLocation('');
      setPortTouched(false);
    } finally {
      setCreating(false);
    }
  }

  function buildPowershellScript(node: RemoteNodeInfo, token: string): string {
    const tp = node.transportProtocol || 'https';
    const targetHost = node.host || fallbackHost;
    const targetPort =
      node.port || (tp === 'tcp' ? defaultTcpPort : tp === 'http' ? 3000 : 443);

    if (tp === 'tcp') {
      return `# DSDPlus Remote Feeder TCP (Windows PowerShell)
$NodeId = "${node.id}"
$ServerHost = "${targetHost}"
$ServerPort = ${targetPort}
$Token = "${token}"
$DsdFolder = "C:\\DSDPlus" # Ruta donde DSDPlus escribe los archivos .event

Write-Host "Conectando por TCP a $ServerHost:$ServerPort para nodo $NodeId"
$Offsets = @{}
$Client = $null
$Writer = $null

function Ensure-TcpConnection {
  if ($script:Client -and $script:Client.Connected) { return $true }
  try {
    if ($script:Client) { $script:Client.Dispose() }
    $script:Client = New-Object System.Net.Sockets.TcpClient($ServerHost, $ServerPort)
    $stream = $script:Client.GetStream()
    $script:Writer = New-Object System.IO.StreamWriter($stream, [System.Text.Encoding]::UTF8)
    $script:Writer.AutoFlush = $true
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
    $script:Writer.WriteLine("AUTH $NodeId $Token")
    $ack = $reader.ReadLine()
    if ($ack -notlike "OK*") { throw "Auth rechazada: $ack" }
    Write-Host "Autenticado via TCP en $ServerHost:$ServerPort"
    return $true
  } catch {
    Write-Warning "Error conectando TCP: $_"
    if ($script:Client) { $script:Client.Dispose(); $script:Client = $null }
    return $false
  }
}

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

      $lines = @($newText -split "\`r?\`n" | Where-Object { $_.Trim() -ne "" })
      if ($lines.Count -gt 0 -and (Ensure-TcpConnection)) {
        $payload = @{ lines = $lines; sourceFile = $f.Name } | ConvertTo-Json -Compress
        try {
          $Writer.WriteLine($payload)
          Write-Host "[$(Get-Date -Format 'HH:mm:ss')] TCP -> $($lines.Count) lineas"
        } catch {
          Write-Warning "Error enviando por TCP: $_"
          if ($Client) { $Client.Dispose(); $Client = $null }
        }
      }
    }
  }
  Start-Sleep -Milliseconds 600
}`;
    }

    const base = formatNodeEndpoint(node, fallbackHost, defaultTcpPort);
    return `# DSDPlus Remote Feeder ${tp.toUpperCase()} (Windows PowerShell)
$NodeId = "${node.id}"
$IngestUrl = "${base}/api/ingest/$NodeId"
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
          Write-Host "[$(Get-Date -Format 'HH:mm:ss')] ${tp.toUpperCase()} -> $($lines.Count) lineas"
        } catch {
          Write-Warning "Error enviando datos: $_"
        }
      }
    }
  }
  Start-Sleep -Milliseconds 750
}`;
  }

  function buildPythonScript(node: RemoteNodeInfo, token: string): string {
    const tp = node.transportProtocol || 'https';
    const targetHost = node.host || fallbackHost;
    const targetPort =
      node.port || (tp === 'tcp' ? defaultTcpPort : tp === 'http' ? 3000 : 443);

    if (tp === 'tcp') {
      return `# DSDPlus Remote Feeder TCP (Python 3)
import glob, json, os, socket, time

NODE_ID = "${node.id}"
HOST = "${targetHost}"
PORT = ${targetPort}
TOKEN = "${token}"
DSD_FOLDER = r"C:\\DSDPlus"  # Ajusta la ruta a tu carpeta DSDPlus

sock = None
offsets = {}

def ensure_conn():
    global sock
    if sock is not None:
        return sock
    s = socket.create_connection((HOST, PORT), timeout=8)
    s.sendall(f"AUTH {NODE_ID} {TOKEN}\\n".encode("utf-8"))
    resp = s.recv(256).decode("utf-8", errors="ignore").strip()
    if not resp.startswith("OK"):
        s.close()
        raise RuntimeError(f"Autenticación TCP rechazada: {resp}")
    sock = s
    print(f"Conectado via TCP a {HOST}:{PORT}")
    return sock

print(f"Observando {DSD_FOLDER} -> tcp://{HOST}:{PORT}")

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
                payload = json.dumps({"lines": lines, "sourceFile": os.path.basename(path)}) + "\\n"
                try:
                    conn = ensure_conn()
                    conn.sendall(payload.encode("utf-8"))
                    print(f"TCP -> {len(lines)} líneas de {os.path.basename(path)}")
                except Exception as exc:
                    print("Error TCP:", exc)
                    if sock:
                        sock.close()
                        sock = None
    time.sleep(0.6)`;
    }

    const base = formatNodeEndpoint(node, fallbackHost, defaultTcpPort);
    return `# DSDPlus Remote Feeder ${tp.toUpperCase()} (Python 3)
import glob, json, os, time, urllib.request

NODE_ID = "${node.id}"
INGEST_URL = f"${base}/api/ingest/{NODE_ID}"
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
                        print(f"${tp.toUpperCase()} -> {len(lines)} líneas de {os.path.basename(path)}")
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
        <div className="rounded-xl bg-amber-50 dark:bg-[#1e293b] border border-amber-300 dark:border-[#fbbf24]/50 p-4 space-y-3">
          <p className="text-xs text-amber-900 dark:text-slate-200 leading-relaxed">
            No se detectó un servidor Node.js en este origen (por ejemplo, GitHub Pages). Puedes
            conectar aquí la URL de un servidor remoto ejecutando{' '}
            <code className="font-mono font-semibold">npm start</code>, o crear nodos abajo para
            generar scripts conectores y probar señales localmente.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              value={serverUrlInput}
              onChange={(e) => setServerUrlInput(e.target.value)}
              placeholder="http://192.168.1.50:3000 o https://tu-servidor.com"
              className="flex-1 min-w-[240px] bg-white dark:bg-[#0f172a] border border-amber-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 dark:focus:border-[#38bdf8]"
            />
            <button
              type="button"
              disabled={connectingServer || !serverUrlInput.trim()}
              onClick={async () => {
                setConnectingServer(true);
                try {
                  await onConnectExternalServer(serverUrlInput.trim());
                } finally {
                  setConnectingServer(false);
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-[#38bdf8] dark:hover:bg-[#22d3ee] text-white dark:text-[#0f172a] font-semibold text-xs disabled:opacity-50"
            >
              {connectingServer ? 'Conectando...' : 'Conectar servidor'}
            </button>
          </div>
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
              Configura la dirección TCP, HTTP o HTTPS con puerto y detección inmediata de protocolo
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

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Transporte de conexión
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
                  placeholder="Ej. 192.168.1.50"
                  className={`w-full bg-slate-50 dark:bg-[#0f172a] border rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none ${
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
                  Protocolo DSDPlus
                </label>
                <select
                  value={defaultProtocol}
                  onChange={(e) => setDefaultProtocol(e.target.value)}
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
            disabled={creating || !hostValid || !portValid}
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
                Ingesta en tiempo real vía TCP (puerto {defaultTcpPort}) o HTTP / HTTPS
              </p>
            </div>
            <Globe className="w-4 h-4 text-cyan-600 dark:text-[#22d3ee]" />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
            {nodes.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Aún no hay nodos remotos registrados. Crea uno indicando TCP, HTTP o HTTPS más puerto
                para obtener su script conector.
              </div>
            ) : (
              nodes.map((node) => {
                const isOnline = node.lastSeenAt !== null && now - node.lastSeenAt < 60000;
                const endpoint = formatNodeEndpoint(node, fallbackHost, defaultTcpPort);
                const protoLabel =
                  node.detectedProtocols && node.detectedProtocols.length > 1
                    ? node.detectedProtocols.join(' / ')
                    : node.detectedProtocol ||
                      (node.defaultProtocol && node.defaultProtocol !== 'Auto'
                        ? node.defaultProtocol
                        : 'Auto (esperando señal)');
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
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-[#a78bfa] border border-violet-200 dark:border-violet-500/30">
                          <Radio className="w-3 h-3" />
                          <span>{protoLabel}</span>
                        </span>
                        <span className="text-slate-400 dark:text-slate-500 text-xs" aria-hidden="true">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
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

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      <span className="text-cyan-700 dark:text-[#22d3ee] font-semibold">
                        {endpoint}
                      </span>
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
                  Agente remoto {(activeScriptNode.transportProtocol || 'https').toUpperCase()} para{' '}
                  {activeScriptNode.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Destino configurado:{' '}
                  <span className="font-mono text-sky-700 dark:text-[#38bdf8]">
                    {formatNodeEndpoint(activeScriptNode, fallbackHost, defaultTcpPort)}
                  </span>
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
                      ? buildPowershellScript(activeScriptNode, tokenForScript)
                      : buildPythonScript(activeScriptNode, tokenForScript)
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
                      ? buildPowershellScript(activeScriptNode, tokenForScript)
                      : buildPythonScript(activeScriptNode, tokenForScript)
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
              ? buildPowershellScript(activeScriptNode, tokenForScript)
              : buildPythonScript(activeScriptNode, tokenForScript)}
          </pre>
        </div>
      )}
    </div>
  );
}
