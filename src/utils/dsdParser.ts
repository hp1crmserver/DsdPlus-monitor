import type {
  AlertRule,
  DSDFileData,
  DSDSystem,
  FilterType,
  FreqEntry,
  FrequencyOccupancyStat,
  KnownFileName,
  P25Entry,
  ParsedEntry,
  ParsedTransmission,
  SimpleEntry,
  SiteEntry,
  TimeSeriesBucket,
} from '../types/dsdplus.ts';

export function parseSimple(lines: string[]): SimpleEntry[] {
  const out: SimpleEntry[] = [];
  lines.forEach((line, idx) => {
    const t = line.trim();
    if (!t || t.startsWith(';')) {
      out.push({ idx, isComment: true, raw: line });
      return;
    }
    const leading = (line.match(/^(\s*)/) || ['', ''])[1];
    const rest = line.slice(leading.length);
    const m = rest.match(/^(\S+)(\s*)(.*)$/);
    if (m) {
      out.push({
        idx,
        isComment: false,
        leading,
        id: m[1],
        sep: m[2] || ' ',
        alias: m[3] || '',
        raw: line,
      });
    } else {
      out.push({
        idx,
        isComment: false,
        leading,
        id: t,
        sep: ' ',
        alias: '',
        raw: line,
      });
    }
  });
  return out;
}

export function parseFreqs(lines: string[]): FreqEntry[] {
  const out: FreqEntry[] = [];
  lines.forEach((line, idx) => {
    const t = line.trim();
    if (!t || t.startsWith(';')) {
      out.push({ idx, isComment: true, raw: line });
      return;
    }
    const parts = line
      .split(/,|\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    out.push({
      idx,
      isComment: false,
      site: parts[0] || '',
      lcn: parts[1] || '',
      freq: parts[2] || '',
      extra: parts.slice(3).join(' '),
      raw: line,
    });
  });
  return out;
}

export function parseP25(lines: string[]): P25Entry[] {
  const out: P25Entry[] = [];
  lines.forEach((line, idx) => {
    const t = line.trim();
    if (!t || t.startsWith(';')) {
      out.push({ idx, isComment: true, raw: line });
      return;
    }
    const parts = line
      .split(/,|\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    out.push({
      idx,
      isComment: false,
      site: parts[0] || '',
      rfss: parts[1] || '',
      sysid: parts[2] || '',
      nac: parts[3] || '',
      wacn: parts[4] || '',
      extra: parts.slice(5).join(' '),
      raw: line,
    });
  });
  return out;
}

export function parseSites(lines: string[]): SiteEntry[] {
  const out: SiteEntry[] = [];
  lines.forEach((line, idx) => {
    const t = line.trim();
    if (!t || t.startsWith(';')) {
      out.push({ idx, isComment: true, raw: line });
      return;
    }
    const parts = line
      .split(/,|\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    out.push({
      idx,
      isComment: false,
      siteName: parts[0] || '',
      protocol: parts[1] || '',
      site: parts[2] || '',
      freqs: parts.slice(3),
      raw: line,
    });
  });
  return out;
}

export function parseByType(name: KnownFileName, lines: string[]): ParsedEntry[] {
  if (name === 'DSDPlus.frequencies') return parseFreqs(lines);
  if (name === 'DSDPlus.P25data') return parseP25(lines);
  if (name === 'DSDPlus.siteLoader') return parseSites(lines);
  return parseSimple(lines);
}

export function detectProtocolFromLine(line: string): string | null {
  if (!line) return null;
  if (/\bNAC[=:\s]+[0-9A-Fa-f]{2,}\b/i.test(line)) return 'P25';
  if (/\b(?:WACN|RFSS|SysID|Sys_ID)[=:\s]+[0-9A-Fa-f]+/i.test(line)) return 'P25';
  if (/\b(?:DCC|CC|Color_?Code|Color\s+Code)[=:\s]+\d+/i.test(line)) return 'DMR';
  if (/\bRAN[=:\s]+\d+/i.test(line)) return 'NXDN';
  if (/\bP25\b|Phase\s*[12]|TDMA/i.test(line)) return 'P25';
  if (/\bDMR\b|MotoTRBO|Cap\+|Con\+|TIII\b|Capacity\s*Plus|Connect\s*Plus/i.test(line)) return 'DMR';
  if (/\bNXDN\b|NEXEDGE|IDAS\b/i.test(line)) return 'NXDN';
  if (/\bProVoice\b/i.test(line)) return 'ProVoice';
  if (/\bEDACS\b/i.test(line)) return 'EDACS';
  if (/\bD-?Star\b/i.test(line)) return 'D-Star';
  if (/\b(?:YSF|Fusion|C4FM)\b/i.test(line)) return 'YSF';
  if (/\bTETRA\b/i.test(line)) return 'TETRA';
  return null;
}

export function detectProtocolFromFilename(fname: string | null | undefined): string | null {
  if (!fname) return null;
  const fn = fname.toLowerCase();
  if (/p25/.test(fn)) return 'P25';
  if (/\.cc\.event/.test(fn) || /dmr|mototrbo|cap\+|con\+/.test(fn)) return 'DMR';
  if (/nxdn|nexedge|idas/.test(fn)) return 'NXDN';
  if (/prov/.test(fn)) return 'ProVoice';
  if (/edacs/.test(fn)) return 'EDACS';
  if (/dstar|d-star/.test(fn)) return 'D-Star';
  if (/ysf|fusion/.test(fn)) return 'YSF';
  return null;
}

export function detectProtocolFromContext(lines: string[], activeEventFile?: string | null): string | null {
  if (!lines.length) return detectProtocolFromFilename(activeEventFile);
  const start = Math.max(0, lines.length - 200);
  for (let i = lines.length - 1; i >= start; i--) {
    const p = detectProtocolFromLine(lines[i]);
    if (p) return p;
  }
  return detectProtocolFromFilename(activeEventFile);
}

export function detectSystemProtocols(
  sys: Pick<DSDSystem, 'rawLogLines' | 'parsedTransmissions' | 'activeEventFile' | 'eventFiles' | 'files'> & {
    defaultProtocol?: string | null;
  }
): { primary: string | null; all: string[] } {
  const counts = new Map<string, number>();
  let latestProtocol: string | null = null;

  const add = (proto: string | null | undefined, weight = 1, isLatest = false) => {
    if (!proto) return;
    const norm = proto.trim();
    if (!norm || norm.toLowerCase() === 'auto') return;
    counts.set(norm, (counts.get(norm) || 0) + weight);
    if (isLatest && !latestProtocol) latestProtocol = norm;
  };

  // 1. Live / recent parsed transmissions (newest has priority)
  const txs = sys.parsedTransmissions || [];
  for (let i = txs.length - 1; i >= Math.max(0, txs.length - 120); i--) {
    const p = txs[i]?.protocol || detectProtocolFromLine(txs[i]?.raw || '');
    if (p) add(p, 3, true);
  }

  // 2. Raw .event lines
  const lines = sys.rawLogLines || [];
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 200); i--) {
    const p = detectProtocolFromLine(lines[i]);
    if (p) add(p, 2, true);
  }

  // 3. Active and discovered .event filenames
  add(detectProtocolFromFilename(sys.activeEventFile), 4, !latestProtocol);
  for (const ef of sys.eventFiles || []) {
    add(detectProtocolFromFilename(ef.name), 2, false);
  }

  // 4. DSDPlus.siteLoader
  const siteFile = sys.files?.['DSDPlus.siteLoader'];
  if (siteFile) {
    for (const entry of siteFile.parsed) {
      if (entry.isComment) continue;
      const se = entry as SiteEntry;
      add(detectProtocolFromLine(se.protocol || '') || detectProtocolFromLine(se.raw), 4, false);
    }
  }

  // 5. DSDPlus.networks
  const netFile = sys.files?.['DSDPlus.networks'];
  if (netFile) {
    for (const entry of netFile.parsed) {
      if (entry.isComment) continue;
      const ne = entry as SimpleEntry;
      add(
        detectProtocolFromLine(`${ne.id || ''} ${ne.alias || ''} ${ne.raw}`),
        4,
        false
      );
    }
  }

  // 6. DSDPlus.P25data presence indicates P25
  const p25File = sys.files?.['DSDPlus.P25data'];
  if (p25File && p25File.parsed.some((e) => !e.isComment)) {
    add('P25', 3, false);
  }

  // 7. DSDPlus.frequencies hints
  const freqFile = sys.files?.['DSDPlus.frequencies'];
  if (freqFile) {
    for (const entry of freqFile.parsed) {
      if (entry.isComment) continue;
      add(detectProtocolFromLine(entry.raw), 2, false);
    }
  }

  // 8. Remote node configured fallback protocol
  if (sys.defaultProtocol && sys.defaultProtocol !== 'Auto') {
    add(sys.defaultProtocol, 1, false);
  }

  const all = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);

  return {
    primary: latestProtocol || all[0] || null,
    all,
  };
}

function extractNumber(text: string, fieldNames: string[]): string | null {
  for (const field of fieldNames) {
    const f = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp('\\b' + f + '\\s*[=:]\\s*(\\d{2,})\\b', 'i'),
      new RegExp('\\b' + f + '\\s+(\\d{2,})\\b', 'i'),
    ];
    for (const pat of patterns) {
      const m = text.match(pat);
      if (m) return m[1];
    }
  }
  return null;
}

function extractAlias(text: string, idValue: string | null): string | null {
  if (!idValue) return null;
  const escId = idValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = text.match(new RegExp('[=:\\s]' + escId + '\\s*\\[([^\\]]+)\\]', 'i'));
  return m ? m[1].trim() : null;
}

export function detectEncryptionAlgorithm(line: string): string | null {
  if (/\bAES[- ]?256\b/i.test(line)) return 'AES-256';
  if (/\bAES[- ]?128\b/i.test(line)) return 'AES-128';
  if (/\bAES\b/i.test(line)) return 'AES';
  if (/\bDES[- ]?OFB\b/i.test(line)) return 'DES-OFB';
  if (/\bDES[- ]?XL\b/i.test(line)) return 'DES-XL';
  if (/\bDES\b/i.test(line)) return 'DES';
  if (/\bADP\b/i.test(line)) return 'ADP';
  if (/\bRC4\b/i.test(line)) return 'RC4';
  if (/\bEP\b/i.test(line)) return 'Basic Privacy';
  return null;
}

export function parseTimestamp(dateStr: string | null, timeStr: string | null): number {
  if (!dateStr || !timeStr) return 0;
  try {
    const normalized = dateStr.replace(/\//g, '-');
    const parts = normalized.split('-');
    let y: string;
    let m: string;
    let d: string;
    if (parts[0].length === 4) {
      y = parts[0];
      m = parts[1];
      d = parts[2];
    } else {
      d = parts[0];
      m = parts[1];
      y = parts[2];
    }
    const ms = new Date(`${y}-${m}-${d}T${timeStr}`).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  } catch {
    return 0;
  }
}

export function parseChannelActivity(line: string, lineIndex?: number): ParsedTransmission {
  const r: ParsedTransmission = {
    raw: line,
    date: null,
    time: null,
    callType: null,
    protocol: null,
    encrypted: false,
    emergency: false,
    privateCall: false,
    encAlgorithm: null,
    talkgroup: null,
    radio: null,
    target: null,
    channel: null,
    slot: null,
    frequency: null,
    nac: null,
    cc: null,
    ran: null,
    site: null,
    rfss: null,
    priority: null,
    duration: null,
    timestampMs: 0,
    slotKey: 'noslot',
    lineIndex,
  };

  const tm =
    line.match(/^\[?(\d{4}[-\/]\d{2}[-\/]\d{2})[ T](\d{2}:\d{2}:\d{2})\]?/) ||
    line.match(/^\[?(\d{2}[-\/]\d{2}[-\/]\d{4})[ T](\d{2}:\d{2}:\d{2})\]?/);
  if (tm) {
    r.date = tm[1];
    r.time = tm[2];
  }

  let rest = line.replace(/^\[?\d{2,4}[-\/]\d{2}[-\/]\d{2,4}[ T]\d{2}:\d{2}:\d{2}\]?\s*/, '');
  const ctM = rest.match(/^([^;]+);/);
  if (ctM) {
    const rawType = ctM[1].trim();
    r.encrypted = /enc/i.test(rawType);
    r.emergency = /emerg/i.test(rawType);
    r.privateCall = /indiv|private|unit/i.test(rawType);
    r.callType = rawType.replace(/^(Enc\s+|Encrypted\s+|Emerg(?:ency)?\s+)/gi, '').trim();
  }

  const tg = extractNumber(rest, ['TG', 'TGID', 'TALKGROUP', 'GROUP', 'GID']);
  if (tg) r.talkgroup = { value: tg, alias: extractAlias(rest, tg) };

  const rid = extractNumber(rest, ['RID', 'SRC', 'SOURCE', 'RADIO', 'RADIOID', 'FROM', 'SRCID']);
  if (rid) r.radio = { value: rid, alias: extractAlias(rest, rid) };

  const tgt = extractNumber(rest, ['TGT', 'TARGET', 'DST', 'DEST', 'TO', 'DSTID']);
  if (tgt) {
    r.target = { value: tgt, alias: extractAlias(rest, tgt) };
    r.privateCall = true;
  }

  const ch = rest.match(/\b(?:Ch|Channel)[=:]\s*(?:LCN\s+)?(\d+)/i);
  if (ch) {
    r.channel = ch[1];
  } else {
    const lcnM = rest.match(/\bLCN[=:\s]+(\d+)\b/i);
    if (lcnM) r.channel = lcnM[1];
  }

  const slot = rest.match(/\b(?:Slot|TS|Timeslot)[=:\s]+(\d+)/i);
  if (slot) r.slot = slot[1];

  const freq =
    rest.match(/\b(?:Freq|Frequency)[=:\s]+([\d.]+)/i) ||
    rest.match(/\b(\d{3,4}\.\d{3,6})\s*(?:MHz)?/i);
  if (freq) r.frequency = freq[1];

  const cc = rest.match(/\b(?:DCC|CC|Color_?Code|Color\s+Code)[=:\s]+(\d+)/i);
  if (cc) r.cc = cc[1];

  const nac = rest.match(/\bNAC[=:\s]+([0-9A-Fa-f]+)/i);
  if (nac) r.nac = nac[1];

  const ran = rest.match(/\bRAN[=:\s]+(\d+)/i);
  if (ran) r.ran = ran[1];

  const site = rest.match(/\bSite[=:\s]+([A-Za-z0-9_-]+)/i);
  if (site) r.site = site[1];

  const rfss = rest.match(/\bRFSS[=:\s]+([A-Za-z0-9_-]+)/i);
  if (rfss) r.rfss = rfss[1];

  const prio = rest.match(/\b(?:Prio|Priority|Pri)[=:\s]+(\d+)/i);
  if (prio) r.priority = prio[1];

  if (/\bEnc(?:rypted)?\b/i.test(rest) || /\bEncryption\b/i.test(rest)) r.encrypted = true;
  if (/\bEmerg(?:ency)?\b/i.test(rest)) r.emergency = true;
  if (r.encrypted) r.encAlgorithm = detectEncryptionAlgorithm(line) || 'ENCRYPTED';

  const dur = rest.match(/(\d+(?:\.\d+)?)\s*s\s*$/);
  if (dur) r.duration = dur[1] + 's';

  r.protocol = detectProtocolFromLine(line);
  r.timestampMs = parseTimestamp(r.date, r.time);
  r.slotKey = r.slot ? `slot${r.slot}` : 'noslot';
  return r;
}

export function matchesFilter(p: ParsedTransmission, filterType: FilterType): boolean {
  if (filterType === 'all') return true;
  if (filterType === 'clear') return !p.encrypted && !p.emergency;
  if (filterType === 'encrypted') return p.encrypted;
  if (filterType === 'emergency') return p.emergency;
  if (filterType === 'private') return p.privateCall || !!p.target;
  return true;
}

export function buildAliasMaps(files: Partial<Record<KnownFileName, DSDFileData>>) {
  const tgMap = new Map<string, string>();
  const ridMap = new Map<string, string>();
  const freqMap = new Map<string, string>(); // channel/lcn -> freq MHz

  const groups = files['DSDPlus.groups'];
  if (groups) {
    for (const e of groups.parsed) {
      const se = e as SimpleEntry;
      if (!se.isComment && se.id && se.alias) tgMap.set(se.id, se.alias);
    }
  }
  const radios = files['DSDPlus.radios'];
  if (radios) {
    for (const e of radios.parsed) {
      const se = e as SimpleEntry;
      if (!se.isComment && se.id && se.alias) ridMap.set(se.id, se.alias);
    }
  }
  const freqs = files['DSDPlus.frequencies'];
  if (freqs) {
    for (const e of freqs.parsed) {
      const fe = e as FreqEntry;
      if (!fe.isComment && fe.lcn && fe.freq) {
        freqMap.set(fe.lcn, fe.freq);
      }
    }
  }
  return { tgMap, ridMap, freqMap };
}

export function enrichTransmission(
  t: ParsedTransmission,
  files: Partial<Record<KnownFileName, DSDFileData>>,
  fallbackProtocol?: string | null
): ParsedTransmission {
  const { tgMap, ridMap, freqMap } = buildAliasMaps(files);
  const enriched: ParsedTransmission = {
    ...t,
    talkgroup: t.talkgroup ? { ...t.talkgroup } : null,
    radio: t.radio ? { ...t.radio } : null,
    target: t.target ? { ...t.target } : null,
  };
  if (enriched.talkgroup && !enriched.talkgroup.alias) {
    enriched.talkgroup.alias = tgMap.get(enriched.talkgroup.value) || null;
  }
  if (enriched.radio && !enriched.radio.alias) {
    enriched.radio.alias = ridMap.get(enriched.radio.value) || null;
  }
  if (enriched.target && !enriched.target.alias) {
    enriched.target.alias = ridMap.get(enriched.target.value) || null;
  }
  if (!enriched.frequency && enriched.channel && freqMap.has(enriched.channel)) {
    enriched.frequency = freqMap.get(enriched.channel) || null;
  }
  if (!enriched.protocol && fallbackProtocol) {
    enriched.protocol = fallbackProtocol;
  }
  return enriched;
}

export function findActiveTransmissionsForSystem(
  sys: DSDSystem,
  filterType: FilterType
): ParsedTransmission[] {
  const transmissions = sys.parsedTransmissions;
  if (!transmissions.length) return [];

  const bySlot = new Map<string, ParsedTransmission>();
  const start = Math.max(0, transmissions.length - 500);
  const ctxProtocol = detectProtocolFromContext(sys.rawLogLines, sys.activeEventFile);

  for (let i = transmissions.length - 1; i >= start; i--) {
    const rawT = transmissions[i];
    if (!rawT.talkgroup && !rawT.radio && !rawT.target && !rawT.frequency) continue;
    if (!matchesFilter(rawT, filterType)) continue;

    const t = enrichTransmission(rawT, sys.files, ctxProtocol);
    if (!bySlot.has(t.slotKey)) {
      bySlot.set(t.slotKey, t);
    }
    if (bySlot.has('slot1') && bySlot.has('slot2')) break;
  }

  const s1 = bySlot.get('slot1');
  const s2 = bySlot.get('slot2');
  if (s1 && s2) {
    const t1 = s1.timestampMs || 0;
    const t2 = s2.timestampMs || 0;
    if (t1 > 0 && t2 > 0 && Math.abs(t1 - t2) <= 5000) return [s1, s2];
    if (t1 === 0 && t2 === 0) return (s1.lineIndex ?? 0) > (s2.lineIndex ?? 0) ? [s1] : [s2];
    if (t1 === 0) return [s2];
    if (t2 === 0) return [s1];
    return t1 > t2 ? [s1] : [s2];
  }
  if (s1) return [s1];
  if (s2) return [s2];
  const first = bySlot.values().next().value;
  return first ? [first] : [];
}

export function computeFrequencyOccupancy(
  systems: DSDSystem[],
  nowMs: number = Date.now()
): FrequencyOccupancyStat[] {
  const map = new Map<string, FrequencyOccupancyStat>();
  let totalCalls = 0;

  for (const sys of systems) {
    const ctxProto = detectProtocolFromContext(sys.rawLogLines, sys.activeEventFile);
    for (const rawT of sys.parsedTransmissions) {
      if (!rawT.talkgroup && !rawT.radio && !rawT.frequency && !rawT.channel) continue;
      const t = enrichTransmission(rawT, sys.files, ctxProto);
      const freqLabel = t.frequency || (t.channel ? `Ch ${t.channel}` : 'Sin frecuencia');
      const key = `${sys.id}::${freqLabel}`;
      totalCalls++;

      const durVal = t.duration ? parseFloat(t.duration.replace(/s$/i, '')) : 4.5;
      const safeDur = Number.isFinite(durVal) && durVal > 0 ? durVal : 4.5;

      let stat = map.get(key);
      if (!stat) {
        stat = {
          key,
          frequency: freqLabel,
          channel: t.channel,
          systemId: sys.id,
          systemName: sys.name,
          systemColor: sys.color,
          protocol: t.protocol,
          site: t.site,
          callCount: 0,
          encryptedCount: 0,
          emergencyCount: 0,
          estimatedDurationSec: 0,
          occupancyPct: 0,
          lastSeenMs: 0,
          lastTg: null,
          lastRid: null,
          isActiveNow: false,
        };
        map.set(key, stat);
      }

      stat.callCount++;
      if (t.encrypted) stat.encryptedCount++;
      if (t.emergency) stat.emergencyCount++;
      stat.estimatedDurationSec += safeDur;
      if (t.protocol && !stat.protocol) stat.protocol = t.protocol;
      if (t.site && !stat.site) stat.site = t.site;
      if (t.channel && !stat.channel) stat.channel = t.channel;

      const ts = t.timestampMs || 0;
      if (ts >= stat.lastSeenMs) {
        stat.lastSeenMs = ts;
        stat.lastTg = t.talkgroup
          ? `${t.talkgroup.value}${t.talkgroup.alias ? ` (${t.talkgroup.alias})` : ''}`
          : stat.lastTg;
        stat.lastRid = t.radio
          ? `${t.radio.value}${t.radio.alias ? ` (${t.radio.alias})` : ''}`
          : stat.lastRid;
      }
    }
  }

  const list = Array.from(map.values());
  const maxCalls = Math.max(1, ...list.map((s) => s.callCount));
  for (const s of list) {
    s.occupancyPct = totalCalls > 0 ? Math.round((s.callCount / totalCalls) * 1000) / 10 : 0;
    s.isActiveNow = s.lastSeenMs > 0 && nowMs - s.lastSeenMs < 15000;
  }

  // Sort by call count descending, keeping relative share accurate
  list.sort((a, b) => b.callCount - a.callCount || b.lastSeenMs - a.lastSeenMs);
  void maxCalls;
  return list;
}

export function computeTimeSeries(
  systems: DSDSystem[],
  bucketMinutes: number = 5,
  bucketCount: number = 12
): TimeSeriesBucket[] {
  const allEvents: ParsedTransmission[] = [];
  for (const sys of systems) {
    for (const t of sys.parsedTransmissions) {
      if (t.timestampMs > 0 && (t.talkgroup || t.radio || t.frequency)) {
        allEvents.push(t);
      }
    }
  }

  if (allEvents.length === 0) return [];

  const maxTs = Math.max(...allEvents.map((e) => e.timestampMs));
  const stepMs = bucketMinutes * 60 * 1000;
  const endBucket = Math.ceil(maxTs / stepMs) * stepMs;
  const startBucket = endBucket - bucketCount * stepMs;

  const buckets: TimeSeriesBucket[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const bStart = startBucket + i * stepMs;
    const d = new Date(bStart);
    const label = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    buckets.push({
      label,
      timestampMs: bStart,
      clear: 0,
      encrypted: 0,
      emergency: 0,
      total: 0,
    });
  }

  for (const ev of allEvents) {
    if (ev.timestampMs < startBucket || ev.timestampMs > endBucket) continue;
    const idx = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((ev.timestampMs - startBucket) / stepMs))
    );
    const b = buckets[idx];
    b.total++;
    if (ev.emergency) b.emergency++;
    else if (ev.encrypted) b.encrypted++;
    else b.clear++;
  }

  return buckets;
}

export function evaluateAlertRule(
  rule: AlertRule,
  tx: ParsedTransmission,
  systemId: string
): string | null {
  if (!rule.enabled) return null;
  if (rule.systemId !== '__all__' && rule.systemId !== systemId) return null;

  const pat = rule.pattern.trim().toLowerCase();

  switch (rule.matchType) {
    case 'emergency':
      return tx.emergency ? 'Señal de EMERGENCIA detectada' : null;
    case 'encrypted':
      return tx.encrypted
        ? `Tráfico cifrado (${tx.encAlgorithm || 'ENCRYPTED'})`
        : null;
    case 'talkgroup':
      if (!pat || !tx.talkgroup) return null;
      if (
        tx.talkgroup.value.toLowerCase() === pat ||
        (tx.talkgroup.alias && tx.talkgroup.alias.toLowerCase().includes(pat))
      ) {
        return `Talkgroup TG ${tx.talkgroup.value}${tx.talkgroup.alias ? ` (${tx.talkgroup.alias})` : ''}`;
      }
      return null;
    case 'radio':
      if (!pat) return null;
      if (
        tx.radio &&
        (tx.radio.value.toLowerCase() === pat ||
          (tx.radio.alias && tx.radio.alias.toLowerCase().includes(pat)))
      ) {
        return `Radio RID ${tx.radio.value}${tx.radio.alias ? ` (${tx.radio.alias})` : ''}`;
      }
      if (
        tx.target &&
        (tx.target.value.toLowerCase() === pat ||
          (tx.target.alias && tx.target.alias.toLowerCase().includes(pat)))
      ) {
        return `Target TGT ${tx.target.value}${tx.target.alias ? ` (${tx.target.alias})` : ''}`;
      }
      return null;
    case 'frequency':
      if (!pat || !tx.frequency) return null;
      if (tx.frequency.toLowerCase().includes(pat)) {
        return `Frecuencia ${tx.frequency} MHz`;
      }
      return null;
    case 'nac_cc':
      if (!pat) return null;
      if (tx.nac && tx.nac.toLowerCase() === pat) return `NAC ${tx.nac}`;
      if (tx.cc && tx.cc.toLowerCase() === pat) return `Color Code ${tx.cc}`;
      if (tx.ran && tx.ran.toLowerCase() === pat) return `RAN ${tx.ran}`;
      return null;
    case 'keyword':
      if (!pat) return null;
      if (tx.raw.toLowerCase().includes(pat)) {
        return `Coincidencia "${rule.pattern.trim()}"`;
      }
      return null;
    default:
      return null;
  }
}

export function buildLineFromFields(
  fileName: KnownFileName,
  fields: Record<string, string>,
  existingFile?: DSDFileData
): string {
  const template = existingFile?.parsed.find((p) => !p.isComment && p.raw);
  if (fileName === 'DSDPlus.frequencies') {
    const sep = template && /,/.test(template.raw) ? ',' : ' ';
    return [fields.site, fields.lcn, fields.freq, fields.extra].filter(Boolean).join(sep);
  }
  if (fileName === 'DSDPlus.P25data') {
    const sep = template && /,/.test(template.raw) ? ',' : ' ';
    return [fields.site, fields.rfss, fields.sysid, fields.nac, fields.wacn, fields.extra]
      .filter(Boolean)
      .join(sep);
  }
  if (fileName === 'DSDPlus.siteLoader') {
    const sep = template && /,/.test(template.raw) ? ',' : ' ';
    const freqs = (fields.freqs || '')
      .split(/[, ]+/)
      .filter(Boolean);
    return [fields.siteName, fields.protocol, fields.site, ...freqs].filter(Boolean).join(sep);
  }
  const simpleTemplate = template as SimpleEntry | undefined;
  const sep = simpleTemplate?.sep || ' ';
  const id = fields.id || '';
  const alias = fields.alias || '';
  return alias ? `${id}${sep}${alias}` : id;
}
