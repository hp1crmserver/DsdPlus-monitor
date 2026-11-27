export type KnownFileName =
  | 'DSDPlus.radios'
  | 'DSDPlus.groups'
  | 'DSDPlus.networks'
  | 'DSDPlus.frequencies'
  | 'DSDPlus.P25data'
  | 'DSDPlus.siteLoader';

export const KNOWN_FILES: KnownFileName[] = [
  'DSDPlus.radios',
  'DSDPlus.groups',
  'DSDPlus.networks',
  'DSDPlus.frequencies',
  'DSDPlus.P25data',
  'DSDPlus.siteLoader',
];

export const SYSTEM_COLOR_PALETTE = [
  '#38bdf8',
  '#22d3ee',
  '#4ade80',
  '#fbbf24',
  '#a78bfa',
  '#fb923c',
  '#f472b6',
  '#f87171',
];

export type FilterType = 'all' | 'clear' | 'encrypted' | 'emergency' | 'private';

export interface IdWithAlias {
  value: string;
  alias: string | null;
}

export interface ParsedTransmission {
  raw: string;
  date: string | null;
  time: string | null;
  callType: string | null;
  protocol: string | null;
  encrypted: boolean;
  emergency: boolean;
  privateCall: boolean;
  encAlgorithm: string | null;
  talkgroup: IdWithAlias | null;
  radio: IdWithAlias | null;
  target: IdWithAlias | null;
  channel: string | null;
  slot: string | null;
  frequency: string | null;
  nac: string | null;
  cc: string | null;
  ran: string | null;
  site: string | null;
  rfss: string | null;
  priority: string | null;
  duration: string | null;
  timestampMs: number;
  slotKey: string;
  lineIndex?: number;
}

export interface SimpleEntry {
  idx: number;
  isComment: boolean;
  raw: string;
  leading?: string;
  id?: string;
  sep?: string;
  alias?: string;
}

export interface FreqEntry {
  idx: number;
  isComment: boolean;
  raw: string;
  site?: string;
  lcn?: string;
  freq?: string;
  extra?: string;
}

export interface P25Entry {
  idx: number;
  isComment: boolean;
  raw: string;
  site?: string;
  rfss?: string;
  sysid?: string;
  nac?: string;
  wacn?: string;
  extra?: string;
}

export interface SiteEntry {
  idx: number;
  isComment: boolean;
  raw: string;
  siteName?: string;
  protocol?: string;
  site?: string;
  freqs?: string[];
}

export type ParsedEntry = SimpleEntry | FreqEntry | P25Entry | SiteEntry;

export interface DSDFileData {
  lines: string[];
  originalLines: string[];
  lineEnding: '\r\n' | '\n';
  exists: boolean;
  dirty: boolean;
  parsed: ParsedEntry[];
}

export interface EventFileInfo {
  name: string;
  size: number;
  sizeKB: string;
  lastModifiedMs: number;
}

export interface FileStatInfo {
  lastModified: number;
  size: number;
  name: string;
}

export type SystemSourceType = 'local' | 'remote';
export type RemoteTransportProtocol = 'https' | 'http' | 'tcp';

export interface DSDSystem {
  id: string;
  name: string;
  color: string;
  source: SystemSourceType;
  location?: string;
  detectedProtocol?: string | null;
  detectedProtocols?: string[];
  // Local File System Access API fields
  dirHandle?: FileSystemDirectoryHandle;
  fileCache: Record<string, string>;
  resolvedNames: Record<string, string>;
  eventFiles: EventFileInfo[];
  activeEventFile: string | null;
  eventMode: string; // '__auto__' or filename
  fileStats: Record<string, FileStatInfo | null>;
  relayToRemoteNodeId?: string | null;
  relayToken?: string | null;
  hasObserver?: boolean;
  // Remote fields
  remoteNodeId?: string;
  transportProtocol?: RemoteTransportProtocol;
  remoteHost?: string;
  remotePort?: number;
  defaultProtocol?: string;
  online?: boolean;
  lastSeenAt?: number | null;
  totalRemoteEvents?: number;
  // Shared data
  files: Partial<Record<KnownFileName, DSDFileData>>;
  rawLogLines: string[];
  parsedTransmissions: ParsedTransmission[];
  lastRxBySlot: Record<string, number>;
  lastLiveRawBySlot: Record<string, string>;
}

export type AlertMatchType =
  | 'talkgroup'
  | 'radio'
  | 'frequency'
  | 'emergency'
  | 'encrypted'
  | 'nac_cc'
  | 'keyword';

export type AlertSeverity = 'critical' | 'high' | 'info';

export interface AlertRule {
  id: string;
  name: string;
  matchType: AlertMatchType;
  pattern: string; // empty for emergency/encrypted
  systemId: string; // '__all__' or specific system id
  severity: AlertSeverity;
  enabled: boolean;
  sound: boolean;
  desktopNotify: boolean;
  hitCount: number;
  lastTriggeredAt: number | null;
  createdAt: number;
}

export interface AlertTriggerEvent {
  id: string;
  ruleId: string;
  ruleName: string;
  severity: AlertSeverity;
  systemId: string;
  systemName: string;
  systemColor: string;
  matchSummary: string;
  transmission: ParsedTransmission;
  triggeredAt: number;
  acknowledged: boolean;
}

export interface RemoteNodeInfo {
  id: string;
  name: string;
  color: string;
  location: string;
  defaultProtocol: string;
  detectedProtocol?: string | null;
  detectedProtocols?: string[];
  transportProtocol?: RemoteTransportProtocol;
  host?: string;
  port?: number;
  createdAt: number;
  lastSeenAt: number | null;
  totalEvents: number;
  tokenPreview: string;
  activeFrequency?: string | null;
  sourceFile?: string | null;
}

export interface FrequencyOccupancyStat {
  key: string;
  frequency: string;
  channel: string | null;
  systemId: string;
  systemName: string;
  systemColor: string;
  protocol: string | null;
  site: string | null;
  callCount: number;
  encryptedCount: number;
  emergencyCount: number;
  estimatedDurationSec: number;
  occupancyPct: number;
  lastSeenMs: number;
  lastTg: string | null;
  lastRid: string | null;
  isActiveNow: boolean;
}

export interface TimeSeriesBucket {
  label: string;
  timestampMs: number;
  clear: number;
  encrypted: number;
  emergency: number;
  total: number;
}
