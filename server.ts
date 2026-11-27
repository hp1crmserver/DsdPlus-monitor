import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import {
  KNOWN_FILES,
  type AlertMatchType,
  type AlertRule,
  type AlertSeverity,
  type AlertTriggerEvent,
  type DSDFileData,
  type KnownFileName,
  type ParsedTransmission,
  type RemoteNodeInfo,
  type RemoteTransportProtocol,
} from './src/types/dsdplus.ts';
import {
  detectProtocolFromContext,
  detectSystemProtocols,
  enrichTransmission,
  evaluateAlertRule,
  parseByType,
  parseChannelActivity,
} from './src/utils/dsdParser.ts';

interface StoredNode extends RemoteNodeInfo {
  tokenHash: string;
  rawLogLines: string[];
  parsedTransmissions: ParsedTransmission[];
  files: Partial<Record<KnownFileName, DSDFileData>>;
}

interface PersistedState {
  nodes: StoredNode[];
  alertRules: AlertRule[];
  alertEvents: AlertTriggerEvent[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'dsdplus-state.json');
const MAX_NODE_EVENTS = 1500;
const MAX_ALERT_EVENTS = 250;
const HTTP_PORT = Number(process.env.PORT) || 3000;
const TCP_INGEST_PORT = Number(process.env.TCP_INGEST_PORT) || 20001;
const MAX_TCP_BUFFER_BYTES = 65536;

function sanitizeTransportProtocol(v: unknown): RemoteTransportProtocol {
  if (v === 'tcp' || v === 'http' || v === 'https') return v;
  return 'https';
}

function defaultPortForTransport(proto: RemoteTransportProtocol): number {
  if (proto === 'tcp') return TCP_INGEST_PORT;
  if (proto === 'http') return HTTP_PORT;
  return 443;
}

function isValidHostInput(host: string): boolean {
  if (!host) return true;
  return /^[a-zA-Z0-9._:\-\[\]]{1,120}$/.test(host);
}

function sanitizeHost(v: unknown): string {
  if (typeof v !== 'string') return '';
  const trimmed = v.trim().slice(0, 120);
  return isValidHostInput(trimmed) ? trimmed : '';
}

function parseOptionalPort(v: unknown): { valid: boolean; port: number | null } {
  if (v === undefined || v === null || v === '') return { valid: true, port: null };
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isInteger(n) || n < 1 || n > 65535) return { valid: false, port: null };
  return { valid: true, port: n };
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeTokenCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function loadPersistedState(): PersistedState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      return {
        nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
        alertRules: Array.isArray(parsed.alertRules) ? parsed.alertRules : [],
        alertEvents: Array.isArray(parsed.alertEvents) ? parsed.alertEvents : [],
      };
    }
  } catch {
    // Start with clean state if corrupted
  }
  return {
    nodes: [],
    alertRules: [
      {
        id: 'rule_emerg_default',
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
    ],
    alertEvents: [],
  };
}

let saveTimer: NodeJS.Timeout | null = null;
function scheduleSave(state: PersistedState): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
    } catch {
      // Ignore disk write issues in read-only environments
    }
  }, 400);
}

function getNodeDetectedProtocols(n: StoredNode) {
  return detectSystemProtocols({
    rawLogLines: n.rawLogLines,
    parsedTransmissions: n.parsedTransmissions,
    activeEventFile: n.sourceFile || null,
    eventFiles: [],
    files: n.files,
    defaultProtocol: n.defaultProtocol,
  });
}

function sanitizeNode(n: StoredNode) {
  const transportProtocol = sanitizeTransportProtocol(n.transportProtocol);
  const portCheck = parseOptionalPort(n.port);
  const port = portCheck.port ?? defaultPortForTransport(transportProtocol);
  const detected = getNodeDetectedProtocols(n);
  return {
    id: n.id,
    name: n.name,
    color: n.color,
    location: n.location,
    defaultProtocol: n.defaultProtocol,
    detectedProtocol: detected.primary,
    detectedProtocols: detected.all,
    transportProtocol,
    host: sanitizeHost(n.host),
    port,
    createdAt: n.createdAt,
    lastSeenAt: n.lastSeenAt,
    totalEvents: n.totalEvents,
    tokenPreview: n.tokenPreview,
    activeFrequency: n.activeFrequency || null,
    sourceFile: n.sourceFile || null,
    rawLogLines: n.rawLogLines,
    parsedTransmissions: n.parsedTransmissions,
    files: n.files,
  };
}

async function startServer() {
  const app = express();
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Node-Token'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  const serverState = loadPersistedState();

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  function broadcast(payload: Record<string, unknown>) {
    const msg = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  }

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        type: 'hello',
        serverTime: Date.now(),
        nodeCount: serverState.nodes.length,
      })
    );
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: Date.now(), nodes: serverState.nodes.length });
  });

  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      nodes: serverState.nodes.map(sanitizeNode),
      alertRules: serverState.alertRules,
      alertEvents: serverState.alertEvents,
      tcpIngestPort: TCP_INGEST_PORT,
    });
  });

  // ── Remote Node Management ──
  app.get('/api/nodes', (_req, res) => {
    res.json({ nodes: serverState.nodes.map(sanitizeNode) });
  });

  app.post('/api/nodes', (req, res) => {
    const body = req.body as {
      name?: unknown;
      color?: unknown;
      location?: unknown;
      defaultProtocol?: unknown;
      transportProtocol?: unknown;
      host?: unknown;
      port?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: 'El nombre del nodo es obligatorio.' });
      return;
    }
    const rawHost = typeof body.host === 'string' ? body.host.trim() : '';
    if (rawHost && !isValidHostInput(rawHost)) {
      res.status(400).json({ error: 'Dirección IP o host inválida.' });
      return;
    }
    const portParsed = parseOptionalPort(body.port);
    if (!portParsed.valid) {
      res.status(400).json({ error: 'Puerto inválido (debe estar entre 1 y 65535).' });
      return;
    }

    const color =
      typeof body.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.color)
        ? body.color
        : '#38bdf8';
    const location =
      typeof body.location === 'string' && body.location.trim()
        ? body.location.trim().slice(0, 80)
        : 'Remoto';
    const defaultProtocol =
      typeof body.defaultProtocol === 'string' && body.defaultProtocol.trim()
        ? body.defaultProtocol.trim().slice(0, 20)
        : 'Auto';
    const transportProtocol = sanitizeTransportProtocol(body.transportProtocol);
    const port = portParsed.port ?? defaultPortForTransport(transportProtocol);
    const host = sanitizeHost(rawHost);

    const ingestToken = crypto.randomBytes(24).toString('hex');
    const node: StoredNode = {
      id: `node_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      name,
      color,
      location,
      defaultProtocol,
      detectedProtocol: defaultProtocol !== 'Auto' ? defaultProtocol : null,
      detectedProtocols: defaultProtocol !== 'Auto' ? [defaultProtocol] : [],
      transportProtocol,
      host,
      port,
      createdAt: Date.now(),
      lastSeenAt: null,
      totalEvents: 0,
      tokenPreview: `${ingestToken.slice(0, 6)}...${ingestToken.slice(-4)}`,
      tokenHash: hashToken(ingestToken),
      activeFrequency: null,
      sourceFile: null,
      rawLogLines: [],
      parsedTransmissions: [],
      files: {},
    };

    serverState.nodes.push(node);
    scheduleSave(serverState);

    const sanitized = sanitizeNode(node);
    broadcast({ type: 'node:created', node: sanitized });
    res.status(201).json({ node: sanitized, ingestToken });
  });

  app.patch('/api/nodes/:id', (req, res) => {
    const node = serverState.nodes.find((n) => n.id === req.params.id);
    if (!node) {
      res.status(404).json({ error: 'Nodo no encontrado.' });
      return;
    }
    const body = req.body as {
      name?: unknown;
      color?: unknown;
      location?: unknown;
      defaultProtocol?: unknown;
      transportProtocol?: unknown;
      host?: unknown;
      port?: unknown;
    };
    if (typeof body.name === 'string' && body.name.trim()) {
      node.name = body.name.trim().slice(0, 60);
    }
    if (typeof body.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.color)) {
      node.color = body.color;
    }
    if (typeof body.location === 'string') {
      node.location = body.location.trim().slice(0, 80);
    }
    if (typeof body.defaultProtocol === 'string' && body.defaultProtocol.trim()) {
      node.defaultProtocol = body.defaultProtocol.trim().slice(0, 20);
    }
    if (body.transportProtocol !== undefined) {
      node.transportProtocol = sanitizeTransportProtocol(body.transportProtocol);
    }
    if (typeof body.host === 'string') {
      const rawHost = body.host.trim();
      if (rawHost && !isValidHostInput(rawHost)) {
        res.status(400).json({ error: 'Dirección IP o host inválida.' });
        return;
      }
      node.host = sanitizeHost(rawHost);
    }
    if (body.port !== undefined) {
      const portParsed = parseOptionalPort(body.port);
      if (!portParsed.valid) {
        res.status(400).json({ error: 'Puerto inválido (debe estar entre 1 y 65535).' });
        return;
      }
      node.port =
        portParsed.port ??
        defaultPortForTransport(sanitizeTransportProtocol(node.transportProtocol));
    }
    scheduleSave(serverState);
    const sanitized = sanitizeNode(node);
    broadcast({ type: 'node:updated', node: sanitized });
    res.json({ node: sanitized });
  });

  app.delete('/api/nodes/:id', (req, res) => {
    const idx = serverState.nodes.findIndex((n) => n.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Nodo no encontrado.' });
      return;
    }
    const [removed] = serverState.nodes.splice(idx, 1);
    scheduleSave(serverState);
    broadcast({ type: 'node:deleted', nodeId: removed.id });
    res.json({ ok: true });
  });

  function processIngestedLines(
    node: StoredNode,
    lines: string[],
    sourceFile?: string,
    frequency?: string,
    databaseSnapshot?: Partial<Record<KnownFileName, string>>
  ) {
    if (databaseSnapshot && typeof databaseSnapshot === 'object') {
      for (const fname of KNOWN_FILES) {
        const text = databaseSnapshot[fname];
        if (typeof text === 'string') {
          const le: '\r\n' | '\n' = text.includes('\r\n') ? '\r\n' : '\n';
          const fileLines = text.split(/\r?\n/);
          if (fileLines.length && fileLines[fileLines.length - 1] === '') fileLines.pop();
          node.files[fname] = {
            lines: fileLines,
            originalLines: [...fileLines],
            lineEnding: le,
            exists: true,
            dirty: false,
            parsed: parseByType(fname, fileLines),
          };
        }
      }
    }

    const cleanLines = lines
      .map((l) => String(l).trim())
      .filter((l) => l.length > 0 && l.length < 2000);

    const addedTransmissions: ParsedTransmission[] = [];
    const triggeredAlerts: AlertTriggerEvent[] = [];

    for (const line of cleanLines) {
      node.rawLogLines.push(line);
      if (node.rawLogLines.length > MAX_NODE_EVENTS) {
        node.rawLogLines.splice(0, node.rawLogLines.length - MAX_NODE_EVENTS);
      }

      const fallbackProto =
        node.defaultProtocol && node.defaultProtocol !== 'Auto'
          ? node.defaultProtocol
          : null;
      const parsed = parseChannelActivity(line, node.rawLogLines.length - 1);
      if (!parsed.frequency && frequency) parsed.frequency = frequency;
      if (!parsed.protocol) {
        parsed.protocol =
          detectProtocolFromContext(node.rawLogLines, sourceFile) || fallbackProto;
      }
      if (!parsed.timestampMs) {
        parsed.timestampMs = Date.now();
      }
      const enriched = enrichTransmission(parsed, node.files, fallbackProto);
      node.parsedTransmissions.push(enriched);
      if (node.parsedTransmissions.length > MAX_NODE_EVENTS) {
        node.parsedTransmissions.splice(
          0,
          node.parsedTransmissions.length - MAX_NODE_EVENTS
        );
      }
      addedTransmissions.push(enriched);
      node.totalEvents++;

      if (enriched.frequency) {
        node.activeFrequency = enriched.frequency;
      }

      for (const rule of serverState.alertRules) {
        const matchSummary = evaluateAlertRule(rule, enriched, node.id);
        if (matchSummary) {
          rule.hitCount++;
          rule.lastTriggeredAt = Date.now();
          const alertEv: AlertTriggerEvent = {
            id: `al_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
            ruleId: rule.id,
            ruleName: rule.name,
            severity: rule.severity,
            systemId: node.id,
            systemName: node.name,
            systemColor: node.color,
            matchSummary,
            transmission: enriched,
            triggeredAt: Date.now(),
            acknowledged: false,
          };
          serverState.alertEvents.unshift(alertEv);
          if (serverState.alertEvents.length > MAX_ALERT_EVENTS) {
            serverState.alertEvents.length = MAX_ALERT_EVENTS;
          }
          triggeredAlerts.push(alertEv);
        }
      }
    }

    node.lastSeenAt = Date.now();
    if (sourceFile) node.sourceFile = sourceFile;
    if (frequency) node.activeFrequency = frequency;
    const detected = getNodeDetectedProtocols(node);
    node.detectedProtocol = detected.primary;
    node.detectedProtocols = detected.all;
    scheduleSave(serverState);

    broadcast({
      type: 'ingest:events',
      nodeId: node.id,
      lastSeenAt: node.lastSeenAt,
      totalEvents: node.totalEvents,
      activeFrequency: node.activeFrequency,
      sourceFile: node.sourceFile,
      detectedProtocol: detected.primary,
      detectedProtocols: detected.all,
      rawLines: cleanLines,
      transmissions: addedTransmissions,
      files: databaseSnapshot ? node.files : undefined,
    });

    for (const alertEv of triggeredAlerts) {
      broadcast({ type: 'alert:triggered', alert: alertEv });
    }

    return { accepted: cleanLines.length, alerts: triggeredAlerts.length };
  }

  // ── Authenticated Remote Feeder Ingest Endpoint ──
  app.post('/api/ingest/:nodeId', (req, res) => {
    const node = serverState.nodes.find((n) => n.id === req.params.nodeId);
    if (!node) {
      res.status(404).json({ error: 'Nodo no encontrado.' });
      return;
    }

    const authHeader = req.header('authorization') || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : (req.header('x-node-token') || '').trim();

    if (!bearerToken || !safeTokenCompare(hashToken(bearerToken), node.tokenHash)) {
      res.status(401).json({ error: 'Token de ingesta inválido o ausente.' });
      return;
    }

    const body = req.body as {
      lines?: unknown;
      line?: unknown;
      sourceFile?: unknown;
      frequency?: unknown;
      databaseSnapshot?: Partial<Record<KnownFileName, string>>;
    };

    const lines: string[] = Array.isArray(body.lines)
      ? body.lines.map(String)
      : typeof body.line === 'string'
      ? [body.line]
      : [];

    const sourceFile = typeof body.sourceFile === 'string' ? body.sourceFile.slice(0, 120) : undefined;
    const frequency = typeof body.frequency === 'string' ? body.frequency.slice(0, 32) : undefined;

    const result = processIngestedLines(
      node,
      lines,
      sourceFile,
      frequency,
      body.databaseSnapshot
    );
    res.json({ ok: true, ...result });
  });

  // Explicit test burst endpoint triggered by user from Remote Nodes UI
  app.post('/api/nodes/:nodeId/test-signal', (req, res) => {
    const node = serverState.nodes.find((n) => n.id === req.params.nodeId);
    if (!node) {
      res.status(404).json({ error: 'Nodo no encontrado.' });
      return;
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())}`;
    const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    const body = req.body as { preset?: unknown };
    const preset = typeof body.preset === 'string' ? body.preset : 'mixed';

    let sampleLines: string[] = [];
    if (preset === 'emergency') {
      sampleLines = [
        `${dateStr} ${timeStr} Emerg Group Call; TG=16001 [Bomberos Centro]; RID=410220 [Unidad Alfa-1]; Ch=12 Freq=460.1250 NAC=293 Site=1 RFSS=1 6.4s`,
      ];
    } else if (preset === 'encrypted') {
      sampleLines = [
        `${dateStr} ${timeStr} Enc Group Call; TG=24500 [Operaciones Tácticas]; RID=778104 [Móvil 04]; Slot=1 CC=7 Freq=453.4750 AES-256 8.2s`,
      ];
    } else {
      sampleLines = [
        `${dateStr} ${timeStr} Group Call; TG=1010 [Despacho Urbano]; RID=330112 [Patrulla 12]; Slot=1 CC=4 Freq=155.4750 Site=1 4.8s`,
        `${dateStr} ${timeStr} Group Call; TG=1025 [Tránsito Vial]; RID=330205 [Motorizada 5]; Slot=2 CC=4 Freq=155.4750 Site=1 3.6s`,
        `${dateStr} ${timeStr} Group Call; TG=16001 [Protección Civil]; RID=410220 [Base Central]; Ch=4 Freq=851.5125 NAC=293 Site=2 RFSS=1 5.1s`,
      ];
    }

    const result = processIngestedLines(node, sampleLines, 'DSDPlus.event');
    res.json({ ok: true, ...result });
  });

  // ── Alert Rules Management ──
  app.get('/api/alerts', (_req, res) => {
    res.json({ alertRules: serverState.alertRules, alertEvents: serverState.alertEvents });
  });

  app.post('/api/alerts', (req, res) => {
    const body = req.body as {
      name?: unknown;
      matchType?: unknown;
      pattern?: unknown;
      systemId?: unknown;
      severity?: unknown;
      sound?: unknown;
      desktopNotify?: unknown;
    };

    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const allowedTypes: AlertMatchType[] = [
      'talkgroup',
      'radio',
      'frequency',
      'emergency',
      'encrypted',
      'nac_cc',
      'keyword',
    ];
    const matchType = allowedTypes.includes(body.matchType as AlertMatchType)
      ? (body.matchType as AlertMatchType)
      : 'talkgroup';
    const pattern = typeof body.pattern === 'string' ? body.pattern.trim().slice(0, 80) : '';
    if (matchType !== 'emergency' && matchType !== 'encrypted' && !pattern) {
      res.status(400).json({ error: 'El patrón de coincidencia es obligatorio.' });
      return;
    }

    const allowedSev: AlertSeverity[] = ['critical', 'high', 'info'];
    const severity = allowedSev.includes(body.severity as AlertSeverity)
      ? (body.severity as AlertSeverity)
      : 'high';

    const rule: AlertRule = {
      id: `rule_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      name: name || `Alerta ${matchType.toUpperCase()} ${pattern}`.trim(),
      matchType,
      pattern,
      systemId: typeof body.systemId === 'string' && body.systemId ? body.systemId : '__all__',
      severity,
      enabled: true,
      sound: body.sound !== false,
      desktopNotify: Boolean(body.desktopNotify),
      hitCount: 0,
      lastTriggeredAt: null,
      createdAt: Date.now(),
    };

    serverState.alertRules.unshift(rule);
    scheduleSave(serverState);
    broadcast({ type: 'alertRule:updated', rules: serverState.alertRules });
    res.status(201).json({ rule });
  });

  app.patch('/api/alerts/:id', (req, res) => {
    const rule = serverState.alertRules.find((r) => r.id === req.params.id);
    if (!rule) {
      res.status(404).json({ error: 'Regla no encontrada.' });
      return;
    }
    const body = req.body as Partial<AlertRule>;
    if (typeof body.enabled === 'boolean') rule.enabled = body.enabled;
    if (typeof body.sound === 'boolean') rule.sound = body.sound;
    if (typeof body.desktopNotify === 'boolean') rule.desktopNotify = body.desktopNotify;
    if (typeof body.name === 'string' && body.name.trim()) rule.name = body.name.trim().slice(0, 80);
    if (typeof body.pattern === 'string') rule.pattern = body.pattern.trim().slice(0, 80);
    if (body.severity === 'critical' || body.severity === 'high' || body.severity === 'info') {
      rule.severity = body.severity;
    }
    scheduleSave(serverState);
    broadcast({ type: 'alertRule:updated', rules: serverState.alertRules });
    res.json({ rule });
  });

  app.delete('/api/alerts/:id', (req, res) => {
    const idx = serverState.alertRules.findIndex((r) => r.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Regla no encontrada.' });
      return;
    }
    serverState.alertRules.splice(idx, 1);
    scheduleSave(serverState);
    broadcast({ type: 'alertRule:updated', rules: serverState.alertRules });
    res.json({ ok: true });
  });

  // Triggered alert events (allows local folder evaluation to also report alerts to server if desired, or acknowledge)
  app.post('/api/alert-events', (req, res) => {
    const body = req.body as { alert?: AlertTriggerEvent };
    if (!body.alert || !body.alert.ruleId || !body.alert.systemName) {
      res.status(400).json({ error: 'Evento de alerta inválido.' });
      return;
    }
    const alertEv: AlertTriggerEvent = {
      ...body.alert,
      id: `al_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      triggeredAt: body.alert.triggeredAt || Date.now(),
      acknowledged: false,
    };
    const rule = serverState.alertRules.find((r) => r.id === alertEv.ruleId);
    if (rule) {
      rule.hitCount++;
      rule.lastTriggeredAt = alertEv.triggeredAt;
    }
    serverState.alertEvents.unshift(alertEv);
    if (serverState.alertEvents.length > MAX_ALERT_EVENTS) {
      serverState.alertEvents.length = MAX_ALERT_EVENTS;
    }
    scheduleSave(serverState);
    broadcast({ type: 'alert:triggered', alert: alertEv });
    res.status(201).json({ alert: alertEv });
  });

  app.post('/api/alert-events/:id/ack', (req, res) => {
    const ev = serverState.alertEvents.find((a) => a.id === req.params.id);
    if (!ev) {
      res.status(404).json({ error: 'Alerta no encontrada.' });
      return;
    }
    ev.acknowledged = true;
    scheduleSave(serverState);
    broadcast({ type: 'alertEvent:ack', id: ev.id });
    res.json({ ok: true });
  });

  app.post('/api/alert-events/ack-all', (_req, res) => {
    for (const ev of serverState.alertEvents) ev.acknowledged = true;
    scheduleSave(serverState);
    broadcast({ type: 'alertEvent:ackAll' });
    res.json({ ok: true });
  });

  app.delete('/api/alert-events', (_req, res) => {
    serverState.alertEvents = [];
    scheduleSave(serverState);
    broadcast({ type: 'alertEvent:cleared' });
    res.json({ ok: true });
  });

  // ── Vite / Static serving ──
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`DSDPlus Monitor server listening on http://0.0.0.0:${HTTP_PORT}`);
  });

  // ── Authenticated TCP Line-Ingest Server for Remote DSDPlus Feeders ──
  const tcpServer = net.createServer((socket) => {
    socket.setEncoding('utf8');
    let authenticatedNodeId: string | null = null;
    let buffer = '';

    const safeWrite = (msg: string) => {
      if (!socket.destroyed && socket.writable) {
        socket.write(msg);
      }
    };

    socket.on('data', (chunk: string) => {
      buffer += chunk;
      if (buffer.length > MAX_TCP_BUFFER_BYTES) {
        safeWrite('ERR BUFFER_LIMIT\n');
        socket.destroy();
        return;
      }

      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).replace(/\r$/, '').trim();
        buffer = buffer.slice(newlineIdx + 1);
        newlineIdx = buffer.indexOf('\n');

        if (!line) continue;

        if (!authenticatedNodeId) {
          let reqNodeId = '';
          let reqToken = '';
          if (line.startsWith('{')) {
            try {
              const obj = JSON.parse(line) as { nodeId?: unknown; token?: unknown };
              reqNodeId = typeof obj.nodeId === 'string' ? obj.nodeId.trim() : '';
              reqToken = typeof obj.token === 'string' ? obj.token.trim() : '';
            } catch {
              safeWrite('ERR BAD_AUTH_JSON\n');
              socket.end();
              return;
            }
          } else {
            const parts = line.split(/\s+/);
            if (parts[0]?.toUpperCase() === 'AUTH' && parts.length >= 3) {
              reqNodeId = parts[1].trim();
              reqToken = parts[2].trim();
            }
          }

          const targetNode = serverState.nodes.find((n) => n.id === reqNodeId);
          if (
            !targetNode ||
            !reqToken ||
            !safeTokenCompare(hashToken(reqToken), targetNode.tokenHash)
          ) {
            safeWrite('ERR UNAUTHORIZED\n');
            socket.end();
            return;
          }

          authenticatedNodeId = targetNode.id;
          safeWrite('OK AUTH\n');
          continue;
        }

        const targetNode = serverState.nodes.find((n) => n.id === authenticatedNodeId);
        if (!targetNode) {
          safeWrite('ERR NODE_NOT_FOUND\n');
          socket.end();
          return;
        }

        if (line.startsWith('{')) {
          try {
            const obj = JSON.parse(line) as {
              lines?: unknown;
              line?: unknown;
              sourceFile?: unknown;
              frequency?: unknown;
              databaseSnapshot?: Partial<Record<KnownFileName, string>>;
            };
            const payloadLines: string[] = Array.isArray(obj.lines)
              ? obj.lines.map(String)
              : typeof obj.line === 'string'
              ? [obj.line]
              : [];
            const src =
              typeof obj.sourceFile === 'string'
                ? obj.sourceFile.slice(0, 120)
                : targetNode.sourceFile || 'tcp-stream.event';
            const freq =
              typeof obj.frequency === 'string' ? obj.frequency.slice(0, 32) : undefined;
            const res = processIngestedLines(
              targetNode,
              payloadLines,
              src,
              freq,
              obj.databaseSnapshot
            );
            safeWrite(`OK ${res.accepted}\n`);
          } catch {
            safeWrite('ERR INVALID_JSON\n');
          }
        } else {
          const res = processIngestedLines(
            targetNode,
            [line],
            targetNode.sourceFile || 'tcp-stream.event'
          );
          safeWrite(`OK ${res.accepted}\n`);
        }
      }
    });

    socket.on('error', () => {
      // Ignore client disconnect errors
    });
  });

  tcpServer.on('error', (err) => {
    console.warn(
      `TCP ingest listener unavailable on port ${TCP_INGEST_PORT}:`,
      (err as Error).message
    );
  });

  tcpServer.listen(TCP_INGEST_PORT, '0.0.0.0', () => {
    console.log(`DSDPlus TCP ingest listening on tcp://0.0.0.0:${TCP_INGEST_PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DSDPlus Monitor server:', err);
  process.exit(1);
});
