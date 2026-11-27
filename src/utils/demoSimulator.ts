import type { DSDFileData, DSDSystem, KnownFileName } from '../types/dsdplus.ts';
import { detectSystemProtocols, parseByType, parseChannelActivity } from './dsdParser.ts';

export const DEMO_SYSTEM_ID = 'demo_dsdplus_sim';

interface DemoEventTemplate {
  proto: 'P25' | 'DMR' | 'NXDN';
  kind: 'clear' | 'encrypted' | 'emergency' | 'private';
  tg?: string;
  rid: string;
  tgt?: string;
  freq: string;
  ch: string;
  slot?: string;
  extra: string;
}

const DEMO_GROUPS_LINES = [
  '; DSDPlus.groups - Simulador Demo',
  '101    Despacho Central',
  '102    Patrulla Zona Norte',
  '105    Táctica Operaciones',
  '201    Bomberos Rescate',
  '210    Ambulancia / SAMU',
  '304    Logística Puerto',
  '412    Mantenimiento Eléctrico',
  '501    Seguridad Aeropuerto',
];

const DEMO_RADIOS_LINES = [
  '; DSDPlus.radios - Simulador Demo',
  '1001   Base Despacho 01',
  '1042   Unidad Alfa-12',
  '1088   Unidad Bravo-08',
  '2015   Autobomba B-15',
  '2044   Paramédico M-04',
  '3021   Supervisor Puerto',
  '4009   Cuadrilla Alta Tensión',
  '5033   Control Pista 03',
];

const DEMO_FREQ_LINES = [
  '; DSDPlus.frequencies - Simulador Demo',
  '1, 1, 851.0125',
  '1, 2, 852.3875',
  '1, 3, 854.9625',
  '2, 1, 453.2125',
  '2, 2, 453.4625',
  '3, 1, 154.7550',
];

const DEMO_NET_LINES = [
  '; DSDPlus.networks - Simulador Demo',
  'P25    MetroTrunk-01',
  'DMR    Red-Industrial-UHF',
  'NXDN   Enlace-Costa',
];

const DEMO_SITE_LINES = [
  '; DSDPlus.siteLoader - Simulador Demo',
  'Cerro_Ancon, P25, 1-001, 851.0125, 852.3875, 854.9625',
  'Puerto_Balboa, DMR, 2-001, 453.2125, 453.4625',
];

const TEMPLATES: DemoEventTemplate[] = [
  {
    proto: 'P25',
    kind: 'clear',
    tg: '101',
    rid: '1042',
    freq: '851.0125',
    ch: '1',
    extra: 'NAC=293 Site=1-001 P25',
  },
  {
    proto: 'DMR',
    kind: 'clear',
    tg: '304',
    rid: '3021',
    freq: '453.2125',
    ch: '4',
    slot: '1',
    extra: 'CC=1 Slot=1 DMR',
  },
  {
    proto: 'DMR',
    kind: 'clear',
    tg: '412',
    rid: '4009',
    freq: '453.2125',
    ch: '4',
    slot: '2',
    extra: 'CC=1 Slot=2 DMR',
  },
  {
    proto: 'P25',
    kind: 'encrypted',
    tg: '105',
    rid: '1088',
    freq: '852.3875',
    ch: '2',
    extra: 'NAC=293 Site=1-001 AES-256 P25',
  },
  {
    proto: 'DMR',
    kind: 'clear',
    tg: '501',
    rid: '5033',
    freq: '453.4625',
    ch: '5',
    slot: '1',
    extra: 'CC=3 Slot=1 DMR',
  },
  {
    proto: 'P25',
    kind: 'private',
    rid: '1001',
    tgt: '1042',
    freq: '854.9625',
    ch: '3',
    extra: 'NAC=293 Site=1-001 P25',
  },
  {
    proto: 'NXDN',
    kind: 'clear',
    tg: '201',
    rid: '2015',
    freq: '154.7550',
    ch: '6',
    extra: 'RAN=12 NXDN',
  },
  {
    proto: 'P25',
    kind: 'clear',
    tg: '210',
    rid: '2044',
    freq: '851.0125',
    ch: '1',
    extra: 'NAC=293 Site=1-001 P25',
  },
];

function formatDsdTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function generateDemoEventLine(
  forcedKind?: 'clear' | 'encrypted' | 'emergency' | 'private',
  timestampMs = Date.now()
): string {
  const ts = formatDsdTimestamp(timestampMs);
  const dur = (1.8 + Math.random() * 6.4).toFixed(1);

  if (forcedKind === 'emergency') {
    return `${ts} Emerg Group Call; TG=201 RID=2015 Ch=1 Freq=851.0125 NAC=293 Site=1-001 Priority=1 P25 ${dur}s`;
  }

  const pool = forcedKind
    ? TEMPLATES.filter((t) => t.kind === forcedKind)
    : TEMPLATES;
  const tpl = pool[Math.floor(Math.random() * pool.length)] || TEMPLATES[0];

  if (tpl.kind === 'encrypted') {
    return `${ts} Enc Group Call; TG=${tpl.tg} RID=${tpl.rid} Ch=${tpl.ch} Freq=${tpl.freq} ${tpl.extra} ${dur}s`;
  }
  if (tpl.kind === 'private' && tpl.tgt) {
    return `${ts} Private Call; RID=${tpl.rid} TGT=${tpl.tgt} Ch=${tpl.ch} Freq=${tpl.freq} ${tpl.extra} ${dur}s`;
  }
  return `${ts} Group Call; TG=${tpl.tg} RID=${tpl.rid} Ch=${tpl.ch} Freq=${tpl.freq} ${tpl.extra} ${dur}s`;
}

function makeFile(name: KnownFileName, lines: string[]): DSDFileData {
  return {
    lines,
    originalLines: [...lines],
    lineEnding: '\n',
    exists: true,
    dirty: false,
    parsed: parseByType(name, lines),
  };
}

export function createDemoSystem(): DSDSystem {
  const now = Date.now();
  const initialLines: string[] = [];
  for (let i = 14; i >= 0; i--) {
    initialLines.push(generateDemoEventLine(undefined, now - i * 18000));
  }

  const parsedTransmissions = initialLines.map((ln, idx) =>
    parseChannelActivity(ln, idx)
  );
  const lastRxBySlot: Record<string, number> = {};
  const lastLiveRawBySlot: Record<string, string> = {};
  const lastTx = parsedTransmissions[parsedTransmissions.length - 1];
  if (lastTx) {
    lastRxBySlot[lastTx.slotKey] = now;
    lastLiveRawBySlot[lastTx.slotKey] = lastTx.raw;
  }

  const demoSys: DSDSystem = {
    id: DEMO_SYSTEM_ID,
    name: 'Demo SDR (Simulador)',
    color: '#22d3ee',
    source: 'local',
    location: 'Simulación local en navegador',
    fileCache: {},
    resolvedNames: {},
    eventFiles: [
      {
        name: 'Demo-Simulador.event',
        size: initialLines.join('\n').length,
        sizeKB: (initialLines.join('\n').length / 1024).toFixed(2),
        lastModifiedMs: now,
      },
    ],
    activeEventFile: 'Demo-Simulador.event',
    eventMode: '__auto__',
    fileStats: {},
    files: {
      'DSDPlus.groups': makeFile('DSDPlus.groups', DEMO_GROUPS_LINES),
      'DSDPlus.radios': makeFile('DSDPlus.radios', DEMO_RADIOS_LINES),
      'DSDPlus.frequencies': makeFile('DSDPlus.frequencies', DEMO_FREQ_LINES),
      'DSDPlus.networks': makeFile('DSDPlus.networks', DEMO_NET_LINES),
      'DSDPlus.siteLoader': makeFile('DSDPlus.siteLoader', DEMO_SITE_LINES),
    },
    rawLogLines: initialLines,
    parsedTransmissions,
    lastRxBySlot,
    lastLiveRawBySlot,
  };
  const detected = detectSystemProtocols(demoSys);
  demoSys.detectedProtocol = detected.primary;
  demoSys.detectedProtocols = detected.all;
  return demoSys;
}
