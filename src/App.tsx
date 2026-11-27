import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KNOWN_FILES,
  SYSTEM_COLOR_PALETTE,
  type AlertMatchType,
  type AlertRule,
  type AlertSeverity,
  type AlertTriggerEvent,
  type DSDFileData,
  type DSDSystem,
  type FilterType,
  type KnownFileName,
  type ParsedTransmission,
  type RemoteNodeInfo,
  type RemoteTransportProtocol,
} from './types/dsdplus.ts';
import {
  buildLineFromFields,
  detectProtocolFromContext,
  detectSystemProtocols,
  enrichTransmission,
  evaluateAlertRule,
  parseByType,
  parseChannelActivity,
} from './utils/dsdParser.ts';
import {
  backupFile,
  discoverEventFiles,
  getFileStats,
  loadAllLocalSystemFiles,
  loadFileIntoSystem,
  loadLocalSystemsPrefs,
  pickActiveEventFile,
  pickLocalDirectory,
  readEventLogTail,
  readFileText,
  refreshFileCache,
  saveLocalSystemsPrefs,
  writeFileText,
} from './utils/fsAccess.ts';
import { playAlertChime } from './utils/sound.ts';
import {
  createDemoSystem,
  DEMO_SYSTEM_ID,
  generateDemoEventLine,
} from './utils/demoSimulator.ts';
import { Sidebar, type NavTab } from './components/Sidebar.tsx';
import { TopBar, type ThemeMode } from './components/TopBar.tsx';
import { LiveMonitorView } from './components/LiveMonitorView.tsx';
import { OccupancyAnalyticsView } from './components/OccupancyAnalyticsView.tsx';
import { AlertsView } from './components/AlertsView.tsx';
import { RemoteMonitoringView } from './components/RemoteMonitoringView.tsx';
import { EventLogView } from './components/EventLogView.tsx';
import { DatabaseView } from './components/DatabaseView.tsx';
import {
  ConnectSystemModal,
  DiagnosticModal,
  EntryModal,
  ManageSystemsModal,
  type EntryModalContext,
} from './components/Modals.tsx';

interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'error';
}

interface BootstrapNodePayload extends RemoteNodeInfo {
  rawLogLines?: string[];
  parsedTransmissions?: ParsedTransmission[];
  files?: Partial<Record<KnownFileName, DSDFileData>>;
}

const THEME_STORAGE_KEY = 'dsdplus-theme';
const LOCAL_ALERTS_KEY = 'dsdplus-local-alerts';
const LOCAL_REMOTE_NODES_KEY = 'dsdplus-local-remote-nodes';
const EXTERNAL_SERVER_KEY = 'dsdplus-external-server';
const WATCHLIST_STORAGE_KEY = 'dsdplus-watchlist';

function getStoredExternalServer(): string {
  try {
    return localStorage.getItem(EXTERNAL_SERVER_KEY) || '';
  } catch {
    return '';
  }
}

function apiUrl(path: string, base: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base.replace(/\/+$/, '')}${clean}` : `.${clean}`;
}

function wsUrl(base: string): string {
  if (base) {
    try {
      const u = new URL(base);
      const wsProto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${u.host}/ws`;
    } catch {
      // fallback below
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function generateClientToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function buildLocalTestLines(
  preset: 'mixed' | 'emergency' | 'encrypted',
  defaultProtocol?: string
): string[] {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())}`;
  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  if (preset === 'emergency') {
    return [
      `${dateStr} ${timeStr} Emerg Group Call; TG=16001 [Bomberos Centro]; RID=410220 [Unidad Alfa-1]; Ch=12 Freq=460.1250 NAC=293 Site=1 RFSS=1 6.4s`,
    ];
  }
  if (preset === 'encrypted') {
    return [
      `${dateStr} ${timeStr} Enc Group Call; TG=24500 [Operaciones Tácticas]; RID=778104 [Móvil 04]; Slot=1 CC=7 Freq=453.4750 AES-256 8.2s`,
    ];
  }
  if (defaultProtocol === 'NXDN') {
    return [
      `${dateStr} ${timeStr} Group Call; TG=201 [Enlace Regional]; RID=2015 [Unidad NX-1]; Ch=6 Freq=154.7550 RAN=12 NXDN 4.5s`,
    ];
  }
  if (defaultProtocol === 'DMR') {
    return [
      `${dateStr} ${timeStr} Group Call; TG=1010 [Despacho Urbano]; RID=330112 [Patrulla 12]; Slot=1 CC=4 Freq=155.4750 Site=1 4.8s`,
      `${dateStr} ${timeStr} Group Call; TG=1025 [Tránsito Vial]; RID=330205 [Motorizada 5]; Slot=2 CC=4 Freq=155.4750 Site=1 3.6s`,
    ];
  }
  return [
    `${dateStr} ${timeStr} Group Call; TG=1010 [Despacho Urbano]; RID=330112 [Patrulla 12]; Slot=1 CC=4 Freq=155.4750 Site=1 4.8s`,
    `${dateStr} ${timeStr} Group Call; TG=16001 [Protección Civil]; RID=410220 [Base Central]; Ch=4 Freq=851.5125 NAC=293 Site=2 RFSS=1 5.1s`,
  ];
}

function getStoredWatchlist(): Set<string> {
  try {
    const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
    }
  } catch {
    // ignore
  }
  return new Set();
}

function getStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    // ignore
  }
  return 'system';
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function createLocalSystem(
  handle: FileSystemDirectoryHandle,
  name: string,
  color: string,
  id?: string,
  eventMode = '__auto__'
): DSDSystem {
  return {
    id: id || `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    color,
    source: 'local',
    dirHandle: handle,
    fileCache: {},
    resolvedNames: {},
    eventFiles: [],
    activeEventFile: null,
    eventMode,
    fileStats: {},
    files: {},
    rawLogLines: [],
    parsedTransmissions: [],
    lastRxBySlot: {},
    lastLiveRawBySlot: {},
  };
}

function withDetectedProtocols(sys: DSDSystem): DSDSystem {
  const detected = detectSystemProtocols(sys);
  return {
    ...sys,
    detectedProtocol: detected.primary,
    detectedProtocols: detected.all,
  };
}

function remoteNodeToSystem(node: BootstrapNodePayload): DSDSystem {
  const sys: DSDSystem = {
    id: node.id,
    name: node.name,
    color: node.color,
    source: 'remote',
    location: node.location,
    remoteNodeId: node.id,
    transportProtocol: node.transportProtocol || 'https',
    remoteHost: node.host,
    remotePort: node.port,
    defaultProtocol: node.defaultProtocol,
    detectedProtocol: node.detectedProtocol ?? null,
    detectedProtocols: node.detectedProtocols ?? [],
    online: node.lastSeenAt !== null && Date.now() - node.lastSeenAt < 60000,
    lastSeenAt: node.lastSeenAt,
    totalRemoteEvents: node.totalEvents,
    fileCache: {},
    resolvedNames: {},
    eventFiles: [],
    activeEventFile: node.sourceFile || 'remote.event',
    eventMode: '__auto__',
    fileStats: {},
    files: node.files || {},
    rawLogLines: node.rawLogLines || [],
    parsedTransmissions: node.parsedTransmissions || [],
    lastRxBySlot: {},
    lastLiveRawBySlot: {},
  };
  const lastTx = sys.parsedTransmissions[sys.parsedTransmissions.length - 1];
  if (lastTx) {
    sys.lastLiveRawBySlot[lastTx.slotKey] = lastTx.raw;
  }
  const detected = detectSystemProtocols(sys);
  sys.detectedProtocol = detected.primary || node.detectedProtocol || null;
  sys.detectedProtocols =
    detected.all.length > 0 ? detected.all : node.detectedProtocols || [];
  return sys;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('live');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>(getStoredTheme);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark);

  const isDark =
    themeMode === 'dark' || (themeMode === 'system' && systemPrefersDark);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch {
      // ignore
    }
  }, [isDark, themeMode]);

  function handleCycleTheme() {
    setThemeMode((prev) =>
      prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system'
    );
  }

  const [systems, setSystems] = useState<DSDSystem[]>([]);
  const [activeSystemIds, setActiveSystemIds] = useState<Set<string>>(() => new Set());
  const [remoteNodes, setRemoteNodes] = useState<RemoteNodeInfo[]>([]);
  const [recentCreatedToken, setRecentCreatedToken] = useState<{
    nodeId: string;
    token: string;
  } | null>(null);

  const [alertRules, setAlertRules] = useState<AlertRule[]>([]);
  const [alertEvents, setAlertEvents] = useState<AlertTriggerEvent[]>([]);

  const [filterType, setFilterType] = useState<FilterType>('all');
  const [wsConnected, setWsConnected] = useState(false);
  const [backendChecked, setBackendChecked] = useState(false);
  const [staticMode, setStaticMode] = useState(false);
  const [externalServerUrl, setExternalServerUrl] = useState<string>(getStoredExternalServer);
  const [tcpIngestPort, setTcpIngestPort] = useState(20001);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshIntervalMs, setRefreshIntervalMs] = useState(2000);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [demoRunning, setDemoRunning] = useState(false);
  const [watchlistKeys, setWatchlistKeys] = useState<Set<string>>(getStoredWatchlist);

  const [connectOpen, setConnectOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [entryModalCtx, setEntryModalCtx] = useState<EntryModalContext | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const systemsRef = useRef(systems);
  systemsRef.current = systems;

  const alertRulesRef = useRef(alertRules);
  alertRulesRef.current = alertRules;

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const activeSystemIdsRef = useRef(activeSystemIds);
  activeSystemIdsRef.current = activeSystemIds;

  const staticModeRef = useRef(staticMode);
  staticModeRef.current = staticMode;

  const externalServerUrlRef = useRef(externalServerUrl);
  externalServerUrlRef.current = externalServerUrl;

  const notify = useCallback(
    (message: string, type: 'success' | 'info' | 'warning' | 'error' = 'info') => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-4), { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  const triggerAlertNotification = useCallback(
    (alertEv: AlertTriggerEvent) => {
      const matchedRule = alertRulesRef.current.find((r) => r.id === alertEv.ruleId);
      if (soundEnabledRef.current && (!matchedRule || matchedRule.sound)) {
        playAlertChime(alertEv.severity);
      }
      notify(`Alerta: ${alertEv.ruleName} · ${alertEv.matchSummary}`, 'warning');
      if (
        matchedRule?.desktopNotify &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(`DSDPlus Alerta: ${alertEv.ruleName}`, {
            body: `${alertEv.systemName} · ${alertEv.matchSummary}`,
          });
        } catch {
          // Ignore Notification errors
        }
      }
    },
    [notify]
  );

  const evaluateLocalNewLines = useCallback(
    async (sys: DSDSystem, newLines: string[]) => {
      if (!newLines.length || !alertRulesRef.current.length) return;
      const ctxProto = detectProtocolFromContext(sys.rawLogLines, sys.activeEventFile);
      for (const line of newLines) {
        const parsed = parseChannelActivity(line);
        const enriched = enrichTransmission(parsed, sys.files, ctxProto);
        for (const rule of alertRulesRef.current) {
          const matchSummary = evaluateAlertRule(rule, enriched, sys.id);
          if (matchSummary) {
            const alertEv: AlertTriggerEvent = {
              id: `al_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              ruleId: rule.id,
              ruleName: rule.name,
              severity: rule.severity,
              systemId: sys.id,
              systemName: sys.name,
              systemColor: sys.color,
              matchSummary,
              transmission: enriched,
              triggeredAt: Date.now(),
              acknowledged: false,
            };
            triggerAlertNotification(alertEv);
            if (staticModeRef.current) {
              setAlertEvents((prev) => [alertEv, ...prev].slice(0, 250));
              setAlertRules((prev) =>
                prev.map((r) =>
                  r.id === rule.id
                    ? { ...r, hitCount: r.hitCount + 1, lastTriggeredAt: alertEv.triggeredAt }
                    : r
                )
              );
            } else {
              fetch(apiUrl('/api/alert-events', externalServerUrlRef.current), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ alert: alertEv }),
              }).catch(() => {});
            }
          }
        }
      }
    },
    [triggerAlertNotification]
  );

  // Persist local alert rules and local remote nodes when running in static mode (e.g. GitHub Pages)
  useEffect(() => {
    if (!staticMode) return;
    try {
      localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(alertRules));
    } catch {
      // ignore
    }
  }, [alertRules, staticMode]);

  useEffect(() => {
    if (!staticMode) return;
    try {
      localStorage.setItem(LOCAL_REMOTE_NODES_KEY, JSON.stringify(remoteNodes));
    } catch {
      // ignore
    }
  }, [remoteNodes, staticMode]);

  // Initial bootstrap: remote nodes + alert rules (with static GitHub Pages fallback)
  useEffect(() => {
    let cancelled = false;

    async function fetchBootstrapFrom(base: string) {
      const res = await fetch(apiUrl('/api/bootstrap', base));
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        return (await res.json()) as {
          nodes?: BootstrapNodePayload[];
          alertRules?: AlertRule[];
          alertEvents?: AlertTriggerEvent[];
          tcpIngestPort?: number;
        };
      }
      return null;
    }

    async function init() {
      let backendAvailable = false;
      let bootNodes: BootstrapNodePayload[] = [];
      let bootRules: AlertRule[] = [];
      let bootEvents: AlertTriggerEvent[] = [];
      let resolvedBase = '';

      const savedBase = getStoredExternalServer();
      const candidates = savedBase ? ['', savedBase] : [''];

      for (const base of candidates) {
        for (let attempt = 0; attempt < (base === '' ? 2 : 1); attempt++) {
          try {
            const bootRes = await fetchBootstrapFrom(base);
            if (bootRes) {
              backendAvailable = true;
              resolvedBase = base;
              bootNodes = Array.isArray(bootRes.nodes) ? bootRes.nodes : [];
              bootRules = Array.isArray(bootRes.alertRules) ? bootRes.alertRules : [];
              bootEvents = Array.isArray(bootRes.alertEvents) ? bootRes.alertEvents : [];
              if (typeof bootRes.tcpIngestPort === 'number') {
                setTcpIngestPort(bootRes.tcpIngestPort);
              }
              break;
            }
          } catch {
            // retry once for transient startup
          }
          if (!backendAvailable && base === '' && attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
          }
        }
        if (backendAvailable) break;
      }

      const localPrefs = await loadLocalSystemsPrefs();
      if (cancelled) return;

      if (backendAvailable) {
        setExternalServerUrl(resolvedBase);
      } else {
        setStaticMode(true);
        try {
          const storedNodes = localStorage.getItem(LOCAL_REMOTE_NODES_KEY);
          if (storedNodes) {
            const parsedNodes = JSON.parse(storedNodes) as BootstrapNodePayload[];
            if (Array.isArray(parsedNodes)) bootNodes = parsedNodes;
          }
        } catch {
          bootNodes = [];
        }
        try {
          const stored = localStorage.getItem(LOCAL_ALERTS_KEY);
          if (stored) {
            bootRules = JSON.parse(stored) as AlertRule[];
          } else {
            bootRules = [
              {
                id: 'rule_emerg_local',
                name: 'Detección de Emergencias',
                matchType: 'emergency',
                pattern: '',
                systemId: '__all__',
                severity: 'critical',
                enabled: true,
                sound: true,
                desktopNotify: false,
                hitCount: 0,
                lastTriggeredAt: null,
                createdAt: Date.now(),
              },
            ];
          }
        } catch {
          bootRules = [];
        }
      }

      setRemoteNodes(bootNodes);
      setAlertRules(bootRules);
      setAlertEvents(bootEvents);

      const remoteSystems = bootNodes.map(remoteNodeToSystem);
      const restoredLocals: DSDSystem[] = [];
      const initialActive = new Set<string>(remoteSystems.map((s) => s.id));

      for (const pref of localPrefs) {
        const sys = createLocalSystem(
          pref.handle,
          pref.name,
          pref.color,
          pref.id,
          pref.eventMode
        );
        await refreshFileCache(sys);
        await discoverEventFiles(sys);
        pickActiveEventFile(sys);
        await loadAllLocalSystemFiles(sys);
        restoredLocals.push(withDetectedProtocols(sys));
        if (pref.active !== false) initialActive.add(sys.id);
      }

      if (cancelled) return;
      setSystems([...restoredLocals, ...remoteSystems]);
      setActiveSystemIds(initialActive);
      setBackendChecked(true);
      setLastUpdatedAt(Date.now());
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // WebSocket real-time stream (only after backend availability is confirmed)
  useEffect(() => {
    if (!backendChecked || staticMode) return;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closedByUnmount = false;

    function connect() {
      if (closedByUnmount || staticModeRef.current) return;
      ws = new WebSocket(wsUrl(externalServerUrl));

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUnmount && !staticModeRef.current) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          if (msg.type === 'node:created' && msg.node) {
            const node = msg.node as BootstrapNodePayload;
            setRemoteNodes((prev) =>
              prev.some((n) => n.id === node.id) ? prev : [...prev, node]
            );
            setSystems((prev) => {
              if (prev.some((s) => s.id === node.id)) return prev;
              return [...prev, remoteNodeToSystem(node)];
            });
            setActiveSystemIds((prev) => {
              const next = new Set(prev);
              next.add(node.id);
              return next;
            });
          } else if (msg.type === 'node:updated' && msg.node) {
            const node = msg.node as BootstrapNodePayload;
            setRemoteNodes((prev) =>
              prev.map((n) => (n.id === node.id ? { ...n, ...node } : n))
            );
            setSystems((prev) =>
              prev.map((s) =>
                s.id === node.id
                  ? withDetectedProtocols({
                      ...s,
                      name: node.name,
                      color: node.color,
                      location: node.location,
                      transportProtocol: node.transportProtocol || s.transportProtocol,
                      remoteHost: node.host ?? s.remoteHost,
                      remotePort: node.port ?? s.remotePort,
                      defaultProtocol: node.defaultProtocol || s.defaultProtocol,
                    })
                  : s
              )
            );
          } else if (msg.type === 'node:deleted' && msg.nodeId) {
            setRemoteNodes((prev) => prev.filter((n) => n.id !== msg.nodeId));
            setSystems((prev) => prev.filter((s) => s.id !== msg.nodeId));
            setActiveSystemIds((prev) => {
              const next = new Set(prev);
              next.delete(msg.nodeId);
              return next;
            });
          } else if (msg.type === 'ingest:events' && msg.nodeId) {
            const now = Date.now();
            const rawLines: string[] = Array.isArray(msg.rawLines) ? msg.rawLines : [];
            const incomingTx: ParsedTransmission[] = Array.isArray(msg.transmissions)
              ? msg.transmissions
              : [];

            setRemoteNodes((prev) =>
              prev.map((n) =>
                n.id === msg.nodeId
                  ? {
                      ...n,
                      lastSeenAt: msg.lastSeenAt || now,
                      totalEvents: msg.totalEvents ?? n.totalEvents,
                      activeFrequency: msg.activeFrequency || n.activeFrequency,
                      sourceFile: msg.sourceFile || n.sourceFile,
                      detectedProtocol: msg.detectedProtocol ?? n.detectedProtocol,
                      detectedProtocols: Array.isArray(msg.detectedProtocols)
                        ? msg.detectedProtocols
                        : n.detectedProtocols,
                    }
                  : n
              )
            );

            setSystems((prev) =>
              prev.map((s) => {
                if (s.id !== msg.nodeId) return s;
                const nextRaw = [...s.rawLogLines, ...rawLines].slice(-1500);
                const nextTx = [...s.parsedTransmissions, ...incomingTx].slice(-1500);
                const nextRx = { ...s.lastRxBySlot };
                const nextLastRaw = { ...s.lastLiveRawBySlot };
                for (const t of incomingTx) {
                  nextRx[t.slotKey] = now;
                  nextLastRaw[t.slotKey] = t.raw;
                }
                const updated = withDetectedProtocols({
                  ...s,
                  online: true,
                  lastSeenAt: msg.lastSeenAt || now,
                  totalRemoteEvents: msg.totalEvents ?? s.totalRemoteEvents,
                  activeEventFile: msg.sourceFile || s.activeEventFile,
                  files: msg.files || s.files,
                  rawLogLines: nextRaw,
                  parsedTransmissions: nextTx,
                  lastRxBySlot: nextRx,
                  lastLiveRawBySlot: nextLastRaw,
                });
                if (msg.detectedProtocol && !updated.detectedProtocol) {
                  updated.detectedProtocol = msg.detectedProtocol;
                }
                return updated;
              })
            );
            setLastUpdatedAt(now);
          } else if (msg.type === 'alert:triggered' && msg.alert) {
            const alertEv = msg.alert as AlertTriggerEvent;
            setAlertEvents((prev) => {
              if (prev.some((a) => a.id === alertEv.id)) return prev;
              return [alertEv, ...prev].slice(0, 250);
            });
            setAlertRules((prev) =>
              prev.map((r) =>
                r.id === alertEv.ruleId
                  ? { ...r, hitCount: r.hitCount + 1, lastTriggeredAt: alertEv.triggeredAt }
                  : r
              )
            );
            triggerAlertNotification(alertEv);
          } else if (msg.type === 'alertRule:updated' && Array.isArray(msg.rules)) {
            setAlertRules(msg.rules);
          } else if (msg.type === 'alertEvent:ack' && msg.id) {
            setAlertEvents((prev) =>
              prev.map((a) => (a.id === msg.id ? { ...a, acknowledged: true } : a))
            );
          } else if (msg.type === 'alertEvent:ackAll') {
            setAlertEvents((prev) => prev.map((a) => ({ ...a, acknowledged: true })));
          } else if (msg.type === 'alertEvent:cleared') {
            setAlertEvents([]);
          }
        } catch {
          // Ignore malformed WS frames
        }
      };
    }

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [backendChecked, staticMode, externalServerUrl, triggerAlertNotification]);

  // Poll local File System Access folders
  const pollLocalFolders = useCallback(async () => {
    const locals = systemsRef.current.filter(
      (s) => s.source === 'local' && activeSystemIdsRef.current.has(s.id)
    );
    if (!locals.length) return;

    let anyUpdated = false;
    const updatedMap = new Map<string, DSDSystem>();

    for (const sys of locals) {
      const clone: DSDSystem = {
        ...sys,
        files: { ...sys.files },
        fileStats: { ...sys.fileStats },
        lastRxBySlot: { ...sys.lastRxBySlot },
        lastLiveRawBySlot: { ...sys.lastLiveRawBySlot },
      };

      await discoverEventFiles(clone);
      if (clone.eventMode === '__auto__') {
        pickActiveEventFile(clone);
      }

      let changedLog = false;
      if (clone.activeEventFile) {
        const stats = await getFileStats(clone, clone.activeEventFile);
        const prev = clone.fileStats['__event__'];
        if (
          !prev ||
          prev.lastModified !== stats?.lastModified ||
          prev.size !== stats?.size
        ) {
          clone.fileStats['__event__'] = stats;
          const tail = await readEventLogTail(clone);
          if (tail !== null) {
            const newLines = tail.split(/\r?\n/).filter((l) => l.trim()).slice(-1500);
            const prevLast = clone.rawLogLines[clone.rawLogLines.length - 1];
            const prevIdx = prevLast ? newLines.lastIndexOf(prevLast) : -1;
            const deltaLines =
              prevIdx >= 0
                ? newLines.slice(prevIdx + 1)
                : newLines.slice(-Math.min(5, newLines.length));

            clone.rawLogLines = newLines;
            clone.parsedTransmissions = newLines.map((ln, idx) =>
              parseChannelActivity(ln, idx)
            );
            const now = Date.now();
            const lastTx =
              clone.parsedTransmissions[clone.parsedTransmissions.length - 1];
            if (lastTx && clone.lastLiveRawBySlot[lastTx.slotKey] !== lastTx.raw) {
              clone.lastLiveRawBySlot[lastTx.slotKey] = lastTx.raw;
              clone.lastRxBySlot[lastTx.slotKey] = now;
            }
            if (deltaLines.length > 0 && sys.rawLogLines.length > 0) {
              await evaluateLocalNewLines(clone, deltaLines);
            }
            changedLog = true;
          }
        }
      }

      let changedConfig = false;
      for (const fname of KNOWN_FILES) {
        const stats = await getFileStats(clone, fname);
        if (!stats) continue;
        const prev = clone.fileStats[fname];
        if (
          !prev ||
          prev.lastModified !== stats.lastModified ||
          prev.size !== stats.size
        ) {
          clone.fileStats[fname] = stats;
          if (!clone.files[fname]?.dirty) {
            await loadFileIntoSystem(clone, fname);
            changedConfig = true;
          }
        }
      }

      if (changedLog || changedConfig) {
        updatedMap.set(clone.id, withDetectedProtocols(clone));
        anyUpdated = true;
      }
    }

    if (anyUpdated) {
      setSystems((prev) => prev.map((s) => updatedMap.get(s.id) || s));
      setLastUpdatedAt(Date.now());
    }
  }, [evaluateLocalNewLines]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(pollLocalFolders, refreshIntervalMs);
    return () => clearInterval(timer);
  }, [autoRefresh, refreshIntervalMs, pollLocalFolders]);

  async function handleConnectLocal(name: string, color: string) {
    try {
      const handle = await pickLocalDirectory();
      const finalName = name || handle.name;
      const rawSys = createLocalSystem(handle, finalName, color);
      await refreshFileCache(rawSys);
      await discoverEventFiles(rawSys);
      pickActiveEventFile(rawSys);
      await loadAllLocalSystemFiles(rawSys);
      const sys = withDetectedProtocols(rawSys);

      const nextSystems = [...systemsRef.current, sys];
      const nextActive = new Set(activeSystemIdsRef.current);
      nextActive.add(sys.id);

      setSystems(nextSystems);
      setActiveSystemIds(nextActive);
      setLastUpdatedAt(Date.now());
      await saveLocalSystemsPrefs(nextSystems, nextActive);

      const protoInfo =
        sys.detectedProtocols && sys.detectedProtocols.length > 0
          ? ` · Protocolo: ${sys.detectedProtocols.join(' / ')}`
          : '';

      if (sys.eventFiles.length === 0) {
        notify(
          `${sys.name} conectado${protoInfo}. No se encontró archivo .event (activa Output → Event Log en DSDPlus).`,
          'warning'
        );
      } else {
        notify(`Carpeta local "${sys.name}" conectada${protoInfo}`, 'success');
      }
    } catch (err) {
      const e = err as Error;
      if (e.name !== 'AbortError') {
        notify(e.message || 'No se pudo conectar la carpeta local', 'error');
      }
    }
  }

  async function handleConnectExternalServer(rawUrl: string): Promise<boolean> {
    const trimmed = rawUrl.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(trimmed)) {
      notify('La URL del servidor debe comenzar con http:// o https://', 'warning');
      return false;
    }
    try {
      const res = await fetch(apiUrl('/api/bootstrap', trimmed));
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        notify('El servidor no respondió con la API de DSDPlus Monitor', 'error');
        return false;
      }
      const bootRes = (await res.json()) as {
        nodes?: BootstrapNodePayload[];
        alertRules?: AlertRule[];
        alertEvents?: AlertTriggerEvent[];
        tcpIngestPort?: number;
      };
      const bootNodes = Array.isArray(bootRes.nodes) ? bootRes.nodes : [];
      const bootRules = Array.isArray(bootRes.alertRules) ? bootRes.alertRules : [];
      const bootEvents = Array.isArray(bootRes.alertEvents) ? bootRes.alertEvents : [];

      try {
        localStorage.setItem(EXTERNAL_SERVER_KEY, trimmed);
      } catch {
        // ignore
      }
      setExternalServerUrl(trimmed);
      setStaticMode(false);
      if (typeof bootRes.tcpIngestPort === 'number') {
        setTcpIngestPort(bootRes.tcpIngestPort);
      }
      setRemoteNodes(bootNodes);
      if (bootRules.length) setAlertRules(bootRules);
      setAlertEvents(bootEvents);

      const remoteSystems = bootNodes.map(remoteNodeToSystem);
      setSystems((prev) => {
        const locals = prev.filter((s) => s.source === 'local');
        return [...locals, ...remoteSystems];
      });
      setActiveSystemIds((prev) => new Set([...prev, ...remoteSystems.map((s) => s.id)]));
      setLastUpdatedAt(Date.now());
      notify(`Conectado al servidor Node.js en ${trimmed}`, 'success');
      return true;
    } catch {
      notify(
        'No se pudo conectar con el servidor remoto (verifica URL, puerto y CORS/HTTPS)',
        'error'
      );
      return false;
    }
  }

  async function handleCreateRemoteNode(input: {
    name: string;
    location: string;
    defaultProtocol: string;
    color: string;
    transportProtocol: RemoteTransportProtocol;
    host: string;
    port: number;
  }) {
    let targetBase = externalServerUrlRef.current;

    if (staticMode) {
      if (input.transportProtocol === 'http' || input.transportProtocol === 'https') {
        const omitPort =
          (input.transportProtocol === 'https' && input.port === 443) ||
          (input.transportProtocol === 'http' && input.port === 80);
        const candidateBase = `${input.transportProtocol}://${input.host}${
          omitPort ? '' : `:${input.port}`
        }`;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1600);
          const probe = await fetch(`${candidateBase}/api/health`, {
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (probe.ok) {
            await handleConnectExternalServer(candidateBase);
            targetBase = candidateBase;
          }
        } catch {
          // Continue with local browser-saved remote node below
        }
      }

      if (!targetBase) {
        const token = generateClientToken();
        const detectedProto =
          input.defaultProtocol && input.defaultProtocol !== 'Auto'
            ? input.defaultProtocol
            : null;
        const localNode: BootstrapNodePayload = {
          id: `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          name: input.name,
          color: input.color,
          location: input.location || 'Remoto',
          defaultProtocol: input.defaultProtocol || 'Auto',
          detectedProtocol: detectedProto,
          detectedProtocols: detectedProto ? [detectedProto] : [],
          transportProtocol: input.transportProtocol,
          host: input.host,
          port: input.port,
          createdAt: Date.now(),
          lastSeenAt: null,
          totalEvents: 0,
          tokenPreview: `${token.slice(0, 6)}...${token.slice(-4)}`,
          activeFrequency: null,
          sourceFile: null,
          rawLogLines: [],
          parsedTransmissions: [],
          files: {},
        };

        setRecentCreatedToken({ nodeId: localNode.id, token });
        setRemoteNodes((prev) => [...prev, localNode]);
        setSystems((prev) => [...prev, remoteNodeToSystem(localNode)]);
        setActiveSystemIds((prev) => new Set([...prev, localNode.id]));
        notify(
          `Nodo remoto "${localNode.name}" (${input.transportProtocol.toUpperCase()} ${input.host}:${input.port}) guardado localmente`,
          'success'
        );
        return;
      }
    }

    const res = await fetch(apiUrl('/api/nodes', targetBase), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      notify(err.error || 'Error creando nodo remoto', 'error');
      return;
    }
    const data = (await res.json()) as {
      node: BootstrapNodePayload;
      ingestToken: string;
    };
    setRecentCreatedToken({ nodeId: data.node.id, token: data.ingestToken });
    setRemoteNodes((prev) =>
      prev.some((n) => n.id === data.node.id) ? prev : [...prev, data.node]
    );
    setSystems((prev) =>
      prev.some((s) => s.id === data.node.id)
        ? prev
        : [...prev, remoteNodeToSystem(data.node)]
    );
    setActiveSystemIds((prev) => new Set([...prev, data.node.id]));
    const protoSuffix = data.node.detectedProtocol
      ? ` · Protocolo: ${data.node.detectedProtocol}`
      : '';
    notify(
      `Nodo remoto "${data.node.name}" (${input.transportProtocol.toUpperCase()}:${input.port}) creado${protoSuffix}`,
      'success'
    );
  }

  async function handleDeleteRemoteNode(nodeId: string) {
    if (staticMode) {
      setRemoteNodes((prev) => prev.filter((n) => n.id !== nodeId));
      setSystems((prev) => prev.filter((s) => s.id !== nodeId));
      notify('Nodo remoto eliminado', 'info');
      return;
    }
    const res = await fetch(
      apiUrl(`/api/nodes/${encodeURIComponent(nodeId)}`, externalServerUrlRef.current),
      {
        method: 'DELETE',
      }
    );
    if (!res.ok) {
      notify('No se pudo eliminar el nodo remoto', 'error');
      return;
    }
    setRemoteNodes((prev) => prev.filter((n) => n.id !== nodeId));
    setSystems((prev) => prev.filter((s) => s.id !== nodeId));
    notify('Nodo remoto eliminado', 'info');
  }

  async function handleSendTestSignal(
    nodeId: string,
    preset: 'mixed' | 'emergency' | 'encrypted'
  ) {
    if (staticMode) {
      const targetNode = remoteNodes.find((n) => n.id === nodeId);
      const sampleLines = buildLocalTestLines(preset, targetNode?.defaultProtocol);
      const now = Date.now();
      const addedTx = sampleLines.map((ln, i) => {
        const p = parseChannelActivity(ln, i);
        if (!p.timestampMs) p.timestampMs = now;
        return p;
      });
      let updatedSysForAlerts: DSDSystem | null = null;
      setSystems((prev) =>
        prev.map((s) => {
          if (s.id !== nodeId) return s;
          const nextRaw = [...s.rawLogLines, ...sampleLines].slice(-1500);
          const nextTx = [...s.parsedTransmissions, ...addedTx].slice(-1500);
          const nextRx = { ...s.lastRxBySlot };
          const nextLastRaw = { ...s.lastLiveRawBySlot };
          for (const t of addedTx) {
            nextRx[t.slotKey] = now;
            nextLastRaw[t.slotKey] = t.raw;
          }
          updatedSysForAlerts = withDetectedProtocols({
            ...s,
            online: true,
            lastSeenAt: now,
            totalRemoteEvents: (s.totalRemoteEvents || 0) + sampleLines.length,
            rawLogLines: nextRaw,
            parsedTransmissions: nextTx,
            lastRxBySlot: nextRx,
            lastLiveRawBySlot: nextLastRaw,
          });
          return updatedSysForAlerts;
        })
      );
      setRemoteNodes((prev) =>
        prev.map((n) => {
          if (n.id !== nodeId) return n;
          const detected = updatedSysForAlerts
            ? detectSystemProtocols(updatedSysForAlerts)
            : { primary: n.detectedProtocol || null, all: n.detectedProtocols || [] };
          const lastFreq = addedTx[addedTx.length - 1]?.frequency || n.activeFrequency;
          return {
            ...n,
            lastSeenAt: now,
            totalEvents: n.totalEvents + sampleLines.length,
            activeFrequency: lastFreq,
            detectedProtocol: detected.primary,
            detectedProtocols: detected.all,
          };
        })
      );
      if (updatedSysForAlerts) {
        await evaluateLocalNewLines(updatedSysForAlerts, sampleLines);
      }
      setLastUpdatedAt(now);
      notify('Señal de prueba inyectada localmente', 'success');
      return;
    }

    const res = await fetch(
      apiUrl(
        `/api/nodes/${encodeURIComponent(nodeId)}/test-signal`,
        externalServerUrlRef.current
      ),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset }),
      }
    );
    if (!res.ok) {
      notify('Error enviando señal de prueba', 'error');
      return;
    }
    notify('Señal de prueba inyectada al flujo en tiempo real', 'success');
  }

  function handleToggleSystem(id: string) {
    setActiveSystemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveLocalSystemsPrefs(systemsRef.current, next);
      return next;
    });
  }

  async function handleRenameSystem(sysId: string, newName: string) {
    const target = systems.find((s) => s.id === sysId);
    if (!target) return;
    if (target.source === 'remote' && !staticMode) {
      await fetch(
        apiUrl(`/api/nodes/${encodeURIComponent(sysId)}`, externalServerUrlRef.current),
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newName }),
        }
      );
    } else if (target.source === 'remote') {
      setRemoteNodes((prev) =>
        prev.map((n) => (n.id === sysId ? { ...n, name: newName } : n))
      );
      setSystems((prev) =>
        prev.map((s) => (s.id === sysId ? { ...s, name: newName } : s))
      );
    } else {
      const next = systems.map((s) => (s.id === sysId ? { ...s, name: newName } : s));
      setSystems(next);
      await saveLocalSystemsPrefs(next, activeSystemIds);
    }
    notify('Nombre actualizado', 'success');
  }

  async function handleRemoveSystem(sysId: string) {
    const target = systems.find((s) => s.id === sysId);
    if (!target) return;
    if (sysId === DEMO_SYSTEM_ID) {
      handleStopDemo();
      return;
    }
    if (target.source === 'remote') {
      await handleDeleteRemoteNode(sysId);
      return;
    }
    const next = systems.filter((s) => s.id !== sysId);
    const nextActive = new Set(activeSystemIds);
    nextActive.delete(sysId);
    setSystems(next);
    setActiveSystemIds(nextActive);
    await saveLocalSystemsPrefs(next, nextActive);
    notify(`Sistema "${target.name}" desconectado`, 'info');
  }

  const pushDemoLines = useCallback(
    (lines: string[]) => {
      const now = Date.now();
      let updatedDemoSys: DSDSystem | null = null;
      setSystems((prev) =>
        prev.map((s) => {
          if (s.id !== DEMO_SYSTEM_ID) return s;
          const nextRaw = [...s.rawLogLines, ...lines].slice(-1500);
          const nextTx = nextRaw.map((ln, idx) => parseChannelActivity(ln, idx));
          const nextRx = { ...s.lastRxBySlot };
          const nextLastRaw = { ...s.lastLiveRawBySlot };
          const lastTx = nextTx[nextTx.length - 1];
          if (lastTx) {
            nextRx[lastTx.slotKey] = now;
            nextLastRaw[lastTx.slotKey] = lastTx.raw;
          }
          updatedDemoSys = withDetectedProtocols({
            ...s,
            rawLogLines: nextRaw,
            parsedTransmissions: nextTx,
            lastRxBySlot: nextRx,
            lastLiveRawBySlot: nextLastRaw,
          });
          return updatedDemoSys;
        })
      );
      setLastUpdatedAt(now);
      const demoSys =
        updatedDemoSys || systemsRef.current.find((s) => s.id === DEMO_SYSTEM_ID);
      if (demoSys) {
        void evaluateLocalNewLines(demoSys, lines);
      }
    },
    [evaluateLocalNewLines]
  );

  useEffect(() => {
    if (!demoRunning) return;
    const timer = setInterval(() => {
      pushDemoLines([generateDemoEventLine()]);
    }, 1500);
    return () => clearInterval(timer);
  }, [demoRunning, pushDemoLines]);

  function handleStartDemo() {
    if (!systemsRef.current.some((s) => s.id === DEMO_SYSTEM_ID)) {
      const demoSys = createDemoSystem();
      setSystems((prev) => [demoSys, ...prev]);
      setActiveSystemIds((prev) => new Set([DEMO_SYSTEM_ID, ...prev]));
      setLastUpdatedAt(Date.now());
    }
    setDemoRunning(true);
    notify('Simulador DSDPlus en vivo iniciado', 'success');
  }

  function handleStopDemo() {
    setDemoRunning(false);
    setSystems((prev) => prev.filter((s) => s.id !== DEMO_SYSTEM_ID));
    setActiveSystemIds((prev) => {
      const next = new Set(prev);
      next.delete(DEMO_SYSTEM_ID);
      return next;
    });
    notify('Simulador demo detenido', 'info');
  }

  function handleToggleWatch(key: string) {
    setWatchlistKeys((prev) => {
      const next = new Set(prev);
      const added = !next.has(key);
      if (added) next.add(key);
      else next.delete(key);
      try {
        localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore
      }
      notify(added ? `Fijado en seguimiento (${key})` : `Quitado de fijados (${key})`, 'info');
      return next;
    });
  }

  function handleQuickCreateAlert(input: {
    name: string;
    matchType: AlertMatchType;
    pattern: string;
    systemId: string;
  }) {
    const exists = alertRulesRef.current.some(
      (r) =>
        r.matchType === input.matchType &&
        r.pattern.toLowerCase() === input.pattern.toLowerCase() &&
        (r.systemId === '__all__' || r.systemId === input.systemId)
    );
    if (exists) {
      notify(`Ya existe una alerta activa para ${input.name}`, 'info');
      return;
    }
    void handleCreateAlertRule({
      name: input.name,
      matchType: input.matchType,
      pattern: input.pattern,
      systemId: '__all__',
      severity: 'high',
      sound: true,
      desktopNotify: false,
    });
  }

  async function handleCreateAlertRule(input: {
    name: string;
    matchType: AlertMatchType;
    pattern: string;
    systemId: string;
    severity: AlertSeverity;
    sound: boolean;
    desktopNotify: boolean;
  }) {
    if (staticMode) {
      const rule: AlertRule = {
        id: `rule_${Date.now().toString(36)}`,
        name: input.name,
        matchType: input.matchType,
        pattern: input.pattern,
        systemId: input.systemId,
        severity: input.severity,
        enabled: true,
        sound: input.sound,
        desktopNotify: input.desktopNotify,
        hitCount: 0,
        lastTriggeredAt: null,
        createdAt: Date.now(),
      };
      setAlertRules((prev) => [rule, ...prev]);
      notify(`Regla "${rule.name}" activada`, 'success');
      return;
    }

    const res = await fetch(apiUrl('/api/alerts', externalServerUrlRef.current), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      notify(err.error || 'Error creando regla', 'error');
      return;
    }
    const data = (await res.json()) as { rule: AlertRule };
    setAlertRules((prev) =>
      prev.some((r) => r.id === data.rule.id) ? prev : [data.rule, ...prev]
    );
    notify(`Regla "${data.rule.name}" activada`, 'success');
  }

  async function handleToggleAlertRule(rule: AlertRule, field: 'enabled' | 'sound') {
    if (staticMode) {
      setAlertRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, [field]: !r[field] } : r))
      );
      return;
    }
    const res = await fetch(
      apiUrl(`/api/alerts/${encodeURIComponent(rule.id)}`, externalServerUrlRef.current),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: !rule[field] }),
      }
    );
    if (!res.ok) return;
    const data = (await res.json()) as { rule: AlertRule };
    setAlertRules((prev) => prev.map((r) => (r.id === rule.id ? data.rule : r)));
  }

  async function handleDeleteAlertRule(ruleId: string) {
    if (staticMode) {
      setAlertRules((prev) => prev.filter((r) => r.id !== ruleId));
      notify('Regla eliminada', 'info');
      return;
    }
    const res = await fetch(
      apiUrl(`/api/alerts/${encodeURIComponent(ruleId)}`, externalServerUrlRef.current),
      {
        method: 'DELETE',
      }
    );
    if (!res.ok) return;
    setAlertRules((prev) => prev.filter((r) => r.id !== ruleId));
    notify('Regla eliminada', 'info');
  }

  async function handleAckAlert(id: string) {
    if (!staticMode) {
      await fetch(
        apiUrl(`/api/alert-events/${encodeURIComponent(id)}/ack`, externalServerUrlRef.current),
        { method: 'POST' }
      );
    }
    setAlertEvents((prev) =>
      prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a))
    );
  }

  async function handleAckAllAlerts() {
    if (!staticMode) {
      await fetch(apiUrl('/api/alert-events/ack-all', externalServerUrlRef.current), {
        method: 'POST',
      });
    }
    setAlertEvents((prev) => prev.map((a) => ({ ...a, acknowledged: true })));
  }

  async function handleClearAlertEvents() {
    if (!staticMode) {
      await fetch(apiUrl('/api/alert-events', externalServerUrlRef.current), {
        method: 'DELETE',
      });
    }
    setAlertEvents([]);
  }

  function handleSaveEntry(
    sys: DSDSystem,
    fileName: KnownFileName,
    fields: Record<string, string>,
    editIdx?: number
  ) {
    const currentFile = sys.files[fileName] || {
      lines: [],
      originalLines: [],
      lineEnding: '\n' as const,
      exists: false,
      dirty: false,
      parsed: [],
    };
    const nextLines = [...currentFile.lines];
    const lineText = buildLineFromFields(fileName, fields, currentFile);
    if (typeof editIdx === 'number') {
      nextLines[editIdx] = lineText;
    } else {
      nextLines.push(lineText);
    }
    const updatedFile: DSDFileData = {
      ...currentFile,
      lines: nextLines,
      dirty: true,
      parsed: parseByType(fileName, nextLines),
    };
    setSystems((prev) =>
      prev.map((s) =>
        s.id === sys.id ? { ...s, files: { ...s.files, [fileName]: updatedFile } } : s
      )
    );
    notify('Entrada actualizada en memoria (pulsa Guardar cambios para escribir a disco)', 'info');
  }

  function handleDeleteEntry(sys: DSDSystem, fileName: KnownFileName, idx: number) {
    const fileData = sys.files[fileName];
    if (!fileData) return;
    const nextLines = [...fileData.lines];
    nextLines.splice(idx, 1);
    const updated: DSDFileData = {
      ...fileData,
      lines: nextLines,
      dirty: true,
      parsed: parseByType(fileName, nextLines),
    };
    setSystems((prev) =>
      prev.map((s) =>
        s.id === sys.id ? { ...s, files: { ...s.files, [fileName]: updated } } : s
      )
    );
    notify('Entrada eliminada en memoria', 'info');
  }

  async function handleSaveFileAll(fileName: KnownFileName) {
    const dirtyLocals = systems.filter(
      (s) => s.source === 'local' && activeSystemIds.has(s.id) && s.files[fileName]?.dirty
    );
    if (!dirtyLocals.length) return;
    let savedCount = 0;
    for (const sys of dirtyLocals) {
      const data = sys.files[fileName];
      if (!data) continue;
      try {
        await backupFile(sys, fileName);
        const content =
          data.lines.join(data.lineEnding) + (data.lines.length ? data.lineEnding : '');
        await writeFileText(sys, fileName, content);
        data.originalLines = [...data.lines];
        data.dirty = false;
        savedCount++;
      } catch {
        notify(`Error guardando ${fileName} en ${sys.name}`, 'error');
      }
    }
    setSystems((prev) => [...prev]);
    if (savedCount > 0) {
      notify(`${fileName} guardado en ${savedCount} sistema(s) con backup .bak`, 'success');
    }
  }

  async function handleReloadFileAll(fileName: KnownFileName) {
    const locals = systems.filter(
      (s) => s.source === 'local' && activeSystemIds.has(s.id)
    );
    for (const sys of locals) {
      await loadFileIntoSystem(sys, fileName);
    }
    setSystems((prev) => [...prev]);
    notify(`${fileName} recargado desde disco`, 'success');
  }

  async function handleManualRefresh() {
    await pollLocalFolders();
    if (!staticMode) {
      const res = await fetch(
        apiUrl('/api/bootstrap', externalServerUrlRef.current)
      ).catch(() => null);
      if (res && res.ok) {
        const data = (await res.json()) as { nodes?: BootstrapNodePayload[] };
        if (Array.isArray(data.nodes)) {
          setRemoteNodes(data.nodes);
          setSystems((prev) => {
            const locals = prev.filter((s) => s.source === 'local');
            return [...locals, ...data.nodes!.map(remoteNodeToSystem)];
          });
        }
      }
    }
    setLastUpdatedAt(Date.now());
    notify('Datos actualizados', 'info');
  }

  async function handleCopyActiveLog() {
    const first = activeSystems[0];
    if (!first || !first.rawLogLines.length) {
      notify('No hay líneas de registro activas para copiar', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(first.rawLogLines.slice(-50).join('\n'));
      notify(`Copiadas últimas líneas de ${first.name}`, 'success');
    } catch {
      notify('No se pudo acceder al portapapeles', 'error');
    }
  }

  async function handleChangeSystemEventMode(systemId: string, mode: string) {
    const target = systems.find((s) => s.id === systemId);
    if (!target || target.source !== 'local') return;
    target.eventMode = mode;
    pickActiveEventFile(target);
    await loadAllLocalSystemFiles(target);
    const updatedTarget = withDetectedProtocols({ ...target });
    const next = systems.map((s) => (s.id === systemId ? updatedTarget : s));
    setSystems(next);
    await saveLocalSystemsPrefs(next, activeSystemIds);
  }

  function handleClearSystemLogs(systemId: string) {
    setSystems((prev) =>
      prev.map((s) => {
        if (systemId !== '__all__' && s.id !== systemId) return s;
        return { ...s, rawLogLines: [], parsedTransmissions: [] };
      })
    );
    notify('Vista de eventos limpiada', 'info');
  }

  const activeSystems = useMemo(
    () => systems.filter((s) => activeSystemIds.has(s.id)),
    [systems, activeSystemIds]
  );

  const localSystems = useMemo(
    () => systems.filter((s) => s.source === 'local'),
    [systems]
  );

  const unreadAlertsCount = useMemo(
    () => alertEvents.filter((a) => !a.acknowledged).length,
    [alertEvents]
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0f172a] text-slate-900 dark:text-[#e2e8f0] flex transition-colors">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        systems={systems}
        activeSystemIds={activeSystemIds}
        onToggleSystem={handleToggleSystem}
        onOpenConnect={() => setConnectOpen(true)}
        onOpenManage={() => setManageOpen(true)}
        unreadAlertsCount={unreadAlertsCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeTab={activeTab}
          wsConnected={wsConnected}
          staticMode={staticMode}
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={setAutoRefresh}
          refreshIntervalMs={refreshIntervalMs}
          onChangeRefreshInterval={setRefreshIntervalMs}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((s) => !s)}
          themeMode={themeMode}
          onCycleTheme={handleCycleTheme}
          lastUpdatedAt={lastUpdatedAt}
          onManualRefresh={handleManualRefresh}
          onOpenConnect={() => setConnectOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {activeTab === 'live' && (
            <LiveMonitorView
              systems={systems}
              activeSystems={activeSystems}
              filterType={filterType}
              onChangeFilter={setFilterType}
              unreadAlertsCount={unreadAlertsCount}
              isDark={isDark}
              watchlistKeys={watchlistKeys}
              onToggleWatch={handleToggleWatch}
              onQuickCreateAlert={handleQuickCreateAlert}
              demoActive={systems.some((s) => s.id === DEMO_SYSTEM_ID)}
              demoRunning={demoRunning}
              onStartDemo={handleStartDemo}
              onToggleDemoRun={() => setDemoRunning((r) => !r)}
              onInjectDemoEvent={(kind) => pushDemoLines([generateDemoEventLine(kind)])}
              onStopDemo={handleStopDemo}
              onOpenConnect={() => setConnectOpen(true)}
              onOpenDiagnostic={() => setDiagOpen(true)}
              onCopyActiveLog={handleCopyActiveLog}
              onGoToAlerts={() => setActiveTab('alerts')}
            />
          )}

          {activeTab === 'occupancy' && (
            <OccupancyAnalyticsView activeSystems={activeSystems} isDark={isDark} />
          )}

          {activeTab === 'alerts' && (
            <AlertsView
              systems={systems}
              rules={alertRules}
              alertEvents={alertEvents}
              onCreateRule={handleCreateAlertRule}
              onToggleRule={handleToggleAlertRule}
              onDeleteRule={handleDeleteAlertRule}
              onAckAlert={handleAckAlert}
              onAckAllAlerts={handleAckAllAlerts}
              onClearAlertEvents={handleClearAlertEvents}
            />
          )}

          {activeTab === 'remote' && (
            <RemoteMonitoringView
              nodes={remoteNodes}
              staticMode={staticMode}
              externalServerUrl={externalServerUrl}
              defaultTcpPort={tcpIngestPort}
              recentCreatedToken={recentCreatedToken}
              onConnectExternalServer={handleConnectExternalServer}
              onCreateNode={handleCreateRemoteNode}
              onDeleteNode={handleDeleteRemoteNode}
              onSendTestSignal={handleSendTestSignal}
              onNotify={notify}
            />
          )}

          {activeTab === 'events' && (
            <EventLogView
              systems={systems}
              activeSystems={activeSystems}
              onChangeSystemEventMode={handleChangeSystemEventMode}
              onReloadLogs={handleManualRefresh}
              onClearSystemLogs={handleClearSystemLogs}
            />
          )}

          {activeTab === 'database' && (
            <DatabaseView
              systems={systems}
              activeSystems={activeSystems}
              onOpenAddEntry={(fileName) => {
                const target = localSystems.find((s) => activeSystemIds.has(s.id)) || localSystems[0];
                if (!target) {
                  notify('Conecta una carpeta local para editar archivos DSDPlus', 'warning');
                  return;
                }
                setEntryModalCtx({ mode: 'add', fileName, sys: target });
              }}
              onOpenEditEntry={(sys, fileName, idx) =>
                setEntryModalCtx({ mode: 'edit', fileName, sys, editIdx: idx })
              }
              onDeleteEntry={handleDeleteEntry}
              onSaveFileAll={handleSaveFileAll}
              onReloadFileAll={handleReloadFileAll}
              onReadRawFile={(sys, fileName) => readFileText(sys, fileName)}
              onSaveRawFile={async (sys, fileName, content) => {
                await backupFile(sys, fileName);
                await writeFileText(sys, fileName, content);
                if (KNOWN_FILES.includes(fileName as KnownFileName)) {
                  await loadFileIntoSystem(sys, fileName as KnownFileName);
                  const updated = withDetectedProtocols({ ...sys });
                  setSystems((prev) =>
                    prev.map((item) => (item.id === sys.id ? updated : item))
                  );
                }
                notify(`${fileName} guardado en ${sys.name}`, 'success');
              }}
              onNotify={notify}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0b1220]/80 px-4 lg:px-6 py-3 transition-colors">
          <div className="max-w-[1600px] w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <span>DSDPlus Monitor Remoto</span>
              <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                v2.0
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
              <span>
                Desarrollado por{' '}
                <strong className="font-semibold text-slate-700 dark:text-slate-200">
                  HP1CRM
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <a
                href="mailto:hp1crm@protonmail.com"
                className="text-sky-600 dark:text-[#38bdf8] hover:underline font-mono"
              >
                hp1crm@protonmail.com
              </a>
            </div>
          </div>
        </footer>
      </div>

      <ConnectSystemModal
        open={connectOpen}
        staticMode={staticMode}
        defaultColor={SYSTEM_COLOR_PALETTE[systems.length % SYSTEM_COLOR_PALETTE.length]}
        defaultTcpPort={tcpIngestPort}
        onClose={() => setConnectOpen(false)}
        onConnectLocal={handleConnectLocal}
        onConnectRemote={handleCreateRemoteNode}
      />

      <ManageSystemsModal
        open={manageOpen}
        systems={systems}
        onClose={() => setManageOpen(false)}
        onRenameSystem={handleRenameSystem}
        onRemoveSystem={handleRemoveSystem}
        onOpenConnect={() => setConnectOpen(true)}
      />

      <EntryModal
        key={
          entryModalCtx
            ? `${entryModalCtx.mode}-${entryModalCtx.fileName}-${entryModalCtx.editIdx ?? 'new'}`
            : 'closed'
        }
        context={entryModalCtx}
        localSystems={localSystems}
        onClose={() => setEntryModalCtx(null)}
        onSave={handleSaveEntry}
      />

      <DiagnosticModal
        open={diagOpen}
        systems={systems}
        onClose={() => setDiagOpen(false)}
      />

      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-2.5 rounded-lg bg-white dark:bg-[#1e293b] border text-xs text-slate-900 dark:text-slate-100 shadow-lg max-w-sm ${
              t.type === 'success'
                ? 'border-emerald-400 dark:border-[#4ade80]/60'
                : t.type === 'warning'
                ? 'border-amber-400 dark:border-[#fbbf24]/60'
                : t.type === 'error'
                ? 'border-red-400 dark:border-[#f87171]/60'
                : 'border-sky-400 dark:border-[#38bdf8]/60'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
