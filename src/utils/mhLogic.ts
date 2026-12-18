import type {
  ActivityStatus,
  ActualBatch,
  ActualRow,
  ContractType,
  CostData,
  MemberMasterEntry,
  PlanActivity,
  PlanAllocation,
  PublicDataPayload,
  TargetRow,
} from '../types';

export const STORE_KEY = 'project_mh_weekly_v9';
export const PLAN_STORE_KEY = 'project_mh_planning_v1';
export const DAILY_STORE_KEY = 'mh_daily_v23';
export const HIDDEN_PROJECTS_KEY = 'mh_hidden_projects_v29';
export const MEMBER_MASTER_STORE_KEY = 'mh_member_master_v1';
export const DEFAULT_SECTION = '0E25';
export const LS_BASE_RATE = 17700;
export const ACTIVITY_STATUSES: ActivityStatus[] = ['Open', 'Ongoing', 'HOLD', 'Close'];

export function normalizeActivityStatus(v: unknown): ActivityStatus {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'ongoing' || s === 'in progress' || s === 'inprogress') return 'Ongoing';
  if (s === 'hold' || s === 'on hold' || s === 'onhold') return 'HOLD';
  if (s === 'close' || s === 'closed') return 'Close';
  return 'Open';
}

export function sortCloseToBottom<T extends { status?: ActivityStatus }>(items: T[]): T[] {
  const active: T[] = [];
  const closed: T[] = [];
  for (const item of items) {
    if (normalizeActivityStatus(item.status) === 'Close') closed.push(item);
    else active.push(item);
  }
  return [...active, ...closed];
}

export const nf = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 });
export const moneyFmt = new Intl.NumberFormat('ja-JP', {
  style: 'currency',
  currency: 'JPY',
  maximumFractionDigits: 0,
});

export const JP_HOLIDAYS = new Set([
  '2026-01-01',
  '2026-01-12',
  '2026-02-11',
  '2026-02-23',
  '2026-03-20',
  '2026-04-29',
  '2026-05-03',
  '2026-05-04',
  '2026-05-05',
  '2026-05-06',
  '2026-07-20',
  '2026-08-11',
  '2026-09-21',
  '2026-09-22',
  '2026-09-23',
  '2026-10-12',
  '2026-11-03',
  '2026-11-23',
  '2027-01-01',
  '2027-01-11',
  '2027-02-11',
  '2027-02-23',
  '2027-03-21',
  '2027-03-22',
  '2027-04-29',
  '2027-05-03',
  '2027-05-04',
  '2027-05-05',
  '2027-07-19',
  '2027-08-11',
  '2027-09-20',
  '2027-09-23',
  '2027-10-11',
  '2027-11-03',
  '2027-11-23',
]);

export function norm(v: unknown): string {
  return String(v ?? '').replace(/^\uFEFF/, '').trim();
}

export function compactName(v: unknown): string {
  return norm(v).replace(/[\s\u3000]+/g, '').toLowerCase();
}

const MEMBER_DISPLAY_ALIASES: Record<string, string> = {
  藤元英里奈: '泉　英里奈',
};

const MEMBER_NAME_EQUIVALENTS: string[][] = [['藤元英里奈', '泉英里奈']];

export function displayMemberName(name: unknown): string {
  const s = norm(name);
  if (!s) return s;
  const alias = MEMBER_DISPLAY_ALIASES[compactName(s)];
  return alias || s;
}

function memberCompactVariants(raw: unknown): Set<string> {
  const base = compactName(raw);
  const out = new Set<string>(base ? [base] : []);
  for (const group of MEMBER_NAME_EQUIVALENTS) {
    if (group.includes(base)) {
      group.forEach((v) => out.add(v));
    }
  }
  return out;
}

export function resolveMemberKey(
  raw: unknown,
  memberMaster?: Record<string, MemberMasterEntry> | null
): string {
  const s = norm(raw);
  if (!s || !memberMaster) return s;

  if (memberMaster[s]) return memberMaster[s].manNo;

  const upper = s.toUpperCase();
  if (memberMaster[upper]) return memberMaster[upper].manNo;

  // Handle combined string like "AC071 猶原　拓海"
  const firstToken = s.split(/[\s\u3000]+/)[0];
  if (firstToken) {
    if (memberMaster[firstToken]) return memberMaster[firstToken].manNo;
    const firstUpper = firstToken.toUpperCase();
    if (memberMaster[firstUpper]) return memberMaster[firstUpper].manNo;
  }

  const variants = memberCompactVariants(s);
  for (const entry of Object.values(memberMaster)) {
    if (variants.has(compactName(entry.manNo))) return entry.manNo;
    if (entry.name) {
      for (const nv of memberCompactVariants(entry.name)) {
        if (variants.has(nv) || variants.has(`${compactName(entry.manNo)}${nv}`)) {
          return entry.manNo;
        }
      }
    }
  }
  return s;
}

export function findMemberEntry(
  memberKey: unknown,
  memberMaster?: Record<string, MemberMasterEntry> | null
): MemberMasterEntry | null {
  const s = norm(memberKey);
  if (!s || !memberMaster) return null;
  if (memberMaster[s]) return memberMaster[s];
  const upper = s.toUpperCase();
  if (memberMaster[upper]) return memberMaster[upper];
  const variants = memberCompactVariants(s);
  for (const entry of Object.values(memberMaster)) {
    if (variants.has(compactName(entry.manNo))) return entry;
    if (entry.name) {
      for (const nv of memberCompactVariants(entry.name)) {
        if (variants.has(nv)) return entry;
      }
    }
  }
  return null;
}

export function formatMemberLabel(
  memberKey: unknown,
  memberMaster?: Record<string, MemberMasterEntry> | null
): string {
  const s = norm(memberKey);
  if (!s || s === 'すべて' || s === '未割当' || s === '未選択') return s;
  const entry = findMemberEntry(s, memberMaster);
  if (entry) {
    const shownName = displayMemberName(entry.name);
    return shownName ? `${entry.manNo} ${shownName}` : entry.manNo;
  }
  return displayMemberName(s);
}

export function resolveMemberSection(
  memberKey: string,
  memberMaster: Record<string, MemberMasterEntry> | null | undefined,
  actuals: ActualRow[],
  fallbackActivitySection?: string
): string {
  const entry = findMemberEntry(memberKey, memberMaster);
  if (entry?.section && norm(entry.section)) return norm(entry.section);

  const resolvedKey = resolveMemberKey(memberKey, memberMaster);
  const keyVariants = memberCompactVariants(memberKey);
  const secs = new Set<string>();
  for (const r of actuals) {
    const rKey = resolveMemberKey(r.manNo || r.member, memberMaster);
    if (rKey === resolvedKey || keyVariants.has(compactName(r.member))) {
      const sec = norm(r.section);
      if (sec) secs.add(sec);
    }
  }
  if (secs.size === 1) return [...secs][0];
  if (secs.size > 1) {
    // Prefer latest actual's section if multiple exist
    for (let i = actuals.length - 1; i >= 0; i--) {
      const r = actuals[i];
      const rKey = resolveMemberKey(r.manNo || r.member, memberMaster);
      if ((rKey === resolvedKey || keyVariants.has(compactName(r.member))) && norm(r.section)) {
        return norm(r.section);
      }
    }
  }
  const fb = norm(fallbackActivitySection);
  return fb || '__unset__';
}

export function monthVal(v: unknown): string | null {
  const m = norm(v).match(/^(\d{4})[-\/]?(\d{1,2})(?:[-\/]\d{1,2})?$/);
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2].padStart(2, '0')}` : null;
}

export function dateVal(v: unknown): Date | null {
  const m = norm(v).match(/^(\d{4})[-\/]?(\d{1,2})[-\/]?(\d{1,2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] &&
    d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3]
    ? d
    : null;
}

export function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: Date, n: number): Date {
  const a = new Date(d);
  a.setUTCDate(a.getUTCDate() + n);
  return a;
}

export function parseNumber(v: unknown): number | null {
  const s = norm(v).replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function csvParse(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let val = '';
  let q = false;
  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (q) {
      if (c === '"' && clean[i + 1] === '"') {
        val += '"';
        i++;
      } else if (c === '"') {
        q = false;
      } else {
        val += c;
      }
    } else if (c === '"') {
      q = true;
    } else if (c === ',') {
      row.push(val);
      val = '';
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      row.push(val);
      if (row.some((x) => norm(x))) out.push(row);
      row = [];
      val = '';
    } else {
      val += c;
    }
  }
  if (q) throw new Error('CSVの引用符が閉じていません');
  row.push(val);
  if (row.some((x) => norm(x))) out.push(row);
  return out;
}

export function parseMemberListCsv(text: string): MemberMasterEntry[] {
  const raw = csvParse(text);
  if (!raw.length) throw new Error('CSVが空です');

  const manNoHeaders = new Set(['Man No.', 'Man No', 'ManNo', 'MAN NO', '社員番号', 'ID28']);
  const nameHeaders = new Set(['Name', 'NAME', '名前', '氏名', 'メンバー', 'ID19']);
  const secExactHeaders = new Set(['Assigned Section', 'Section Code', 'ID14', 'ID29']);
  const secFallbackHeaders = new Set(['Section', '所属', '部署', 'セクション']);

  let hIndex = -1;
  let manNoIx = -1;
  let nameIx = -1;
  let secIx = -1;

  for (let r = 0; r < Math.min(raw.length, 15); r++) {
    const heads = raw[r].map(norm);
    const above = r > 0 ? raw[r - 1].map(norm) : [];

    let mIx = heads.findIndex((h) => manNoHeaders.has(h));
    if (mIx < 0) mIx = above.findIndex((h) => h === 'ID28');

    let nIx = heads.findIndex((h) => nameHeaders.has(h));
    if (nIx < 0) nIx = above.findIndex((h) => h === 'ID19');

    if (mIx >= 0 && nIx >= 0) {
      hIndex = r;
      manNoIx = mIx;
      nameIx = nIx;

      secIx = heads.findIndex((h) => secExactHeaders.has(h));
      if (secIx < 0) secIx = above.findIndex((h) => h === 'ID14' || h === 'ID29');
      if (secIx < 0) secIx = heads.findIndex((h) => secFallbackHeaders.has(h));
      break;
    }
  }

  if (hIndex < 0 || manNoIx < 0 || nameIx < 0) {
    throw new Error('必要な列が見つかりません: Man No.（または社員番号）と Name（または氏名・メンバー）');
  }

  const map = new Map<string, MemberMasterEntry>();
  for (let i = hIndex + 1; i < raw.length; i++) {
    const manNo = norm(raw[i][manNoIx]);
    const name = norm(raw[i][nameIx]);
    const section = secIx >= 0 ? norm(raw[i][secIx]) : '';
    if (!manNo || !name) continue;
    const prev = map.get(manNo);
    map.set(manNo, {
      manNo,
      name: name || prev?.name || '',
      section: section || prev?.section || '',
    });
  }

  if (!map.size) {
    throw new Error('有効なメンバー行（Man No. と 名前）が見つかりませんでした');
  }
  return [...map.values()];
}

export function parseTargetCsv(
  text: string,
  memberMaster?: Record<string, MemberMasterEntry> | null
): TargetRow[] {
  const raw = csvParse(text);
  const cols = ['対象月', 'Project', 'Activity', 'メンバー', '目標MH'];
  const hIndex = raw.findIndex((r) => cols.every((c) => r.map(norm).includes(c)));
  if (hIndex < 0) throw new Error('必要な列が見つかりません: ' + cols.join(', '));
  const heads = raw[hIndex].map(norm);
  const ix = cols.map((c) => heads.indexOf(c));
  const manNoIx = heads.findIndex((h) =>
    ['Man No.', 'Man No', 'ManNo', '社員番号', 'ID28'].includes(h)
  );
  const data: TargetRow[] = [];
  const bad: number[] = [];
  for (let i = hIndex + 1; i < raw.length; i++) {
    const v = ix.map((j) => norm(raw[i][j]));
    const period = monthVal(v[0]);
    const mh = parseNumber(v[4]);
    const rawManNo = manNoIx >= 0 ? norm(raw[i][manNoIx]) : '';
    if (!period || !v[1] || !v[2] || (!v[3] && !rawManNo) || mh === null) {
      bad.push(i + 1);
      continue;
    }
    const memberKey = rawManNo
      ? resolveMemberKey(rawManNo, memberMaster)
      : resolveMemberKey(v[3], memberMaster);
    data.push({
      month: period,
      project: v[1],
      activity: v[2],
      member: memberKey,
      mh,
    });
  }
  if (bad.length) {
    throw new Error('不正な行: ' + bad.slice(0, 10).join(', ') + '（変更は反映しません）');
  }
  return data;
}

export function parseActualCsv(
  text: string,
  memberMaster?: Record<string, MemberMasterEntry> | null
): ActualRow[] {
  const raw = csvParse(text);
  let real = false;
  let cols = ['Date', 'Name', 'Group Code', 'MH'];
  let hIndex = raw.findIndex((r) => cols.every((c) => r.map(norm).includes(c)));
  if (hIndex >= 0) {
    real = true;
  } else {
    cols = ['日付', 'メンバー', 'Project', '実績MH'];
    hIndex = raw.findIndex((r) => cols.every((c) => r.map(norm).includes(c)));
  }
  if (hIndex < 0) throw new Error('必要な列が見つかりません: ' + cols.join(', '));
  const heads = raw[hIndex].map(norm);
  const aboveHeads = hIndex > 0 ? raw[hIndex - 1].map(norm) : [];
  const ix = cols.map((c) => heads.indexOf(c));

  let sectionIx = heads.indexOf('Assigned Section');
  if (sectionIx < 0) {
    sectionIx = aboveHeads.findIndex((h) => h === 'ID14' || h === 'ID29');
  }
  const jobIx =
    heads.indexOf('Project Code') >= 0
      ? heads.indexOf('Project Code')
      : aboveHeads.indexOf('ID9');
  let manNoIx = heads.findIndex((h) =>
    ['Man No.', 'Man No', 'ManNo', '社員番号', 'ID28'].includes(h)
  );
  if (manNoIx < 0) manNoIx = aboveHeads.indexOf('ID28');

  const data: ActualRow[] = [];
  const bad: number[] = [];
  for (let i = hIndex + 1; i < raw.length; i++) {
    const v = ix.map((j) => norm(raw[i][j]));
    const period = dateVal(v[0]);
    const mh = parseNumber(v[3]);
    const rawManNo = manNoIx >= 0 ? norm(raw[i][manNoIx]) : '';
    const rawName = v[1];
    if (!period || (!rawName && !rawManNo) || !v[2] || mh === null) {
      bad.push(i + 1);
      continue;
    }
    const dayStr = iso(period);
    const canonicalMember = rawManNo
      ? rawManNo
      : resolveMemberKey(rawName, memberMaster);
    data.push({
      date: period,
      day: dayStr,
      month: dayStr.slice(0, 7),
      member: canonicalMember,
      manNo: rawManNo || undefined,
      memberName: rawName || undefined,
      project: v[2],
      mh,
      section: sectionIx >= 0 ? norm(raw[i][sectionIx]) : '',
      job: jobIx >= 0 ? norm(raw[i][jobIx]) : '',
    });
  }
  if (bad.length) {
    throw new Error('不正な行: ' + bad.slice(0, 10).join(', ') + '（変更は反映しません）');
  }
  return data;
}

export async function decodeFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('shift_jis').decode(buf);
  }
}

export function projectColors(code: string): {
  color: string;
  tint: string;
  chip: string;
} | null {
  if (!code || code === 'すべて') return null;
  let h = 2166136261;
  for (const ch of code) {
    h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  }
  const hue = ((h >>> 0) % 24) * 15;
  return {
    color: `hsl(${hue} 75% 42%)`,
    tint: `hsl(${hue} 90% 96%)`,
    chip: `hsl(${hue} 83% 88%)`,
  };
}

export function monthWeeks(month: string): { start: Date; end: Date }[] {
  if (!/^\d{4}-\d{2}$/.test(month)) return [];
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const out: { start: Date; end: Date }[] = [];
  let start = new Date(first);
  while (start <= last) {
    const daysToFriday = (5 - start.getUTCDay() + 7) % 7;
    let end = addDays(start, daysToFriday);
    if (end > last) end = new Date(last);
    out.push({ start: new Date(start), end });
    start = addDays(end, 1);
  }
  return out;
}

export function fullWeekStart(date: Date): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7));
  return d;
}

export function periodKey(r: { date?: Date; day?: string; month?: string }): string {
  const d = r.date instanceof Date ? r.date : dateVal(r.day);
  if (!d) return '';
  return `${r.month || iso(d).slice(0, 7)}|${iso(fullWeekStart(d))}`;
}

export function reportWeeks(actuals: ActualRow[]): Date[] {
  const starts = new Map<string, Date>();
  for (const r of actuals) {
    const d = fullWeekStart(r.date);
    starts.set(iso(d), d);
  }
  return [...starts.values()].sort((a, b) => b.getTime() - a.getTime());
}

export function workday(d: Date | null): boolean {
  if (!d) return false;
  const wd = d.getUTCDay();
  const key = iso(d);
  return wd !== 0 && wd !== 6 && !JP_HOLIDAYS.has(key) && key.slice(5) !== '01-15';
}

export function scheduleFinish(start: string, mh: number): string {
  let d = dateVal(start);
  if (!d || !Number.isFinite(mh) || mh < 0) return '';
  if (![2026, 2027].includes(d.getUTCFullYear())) return '';
  if (mh === 0) return iso(d);
  let count = Math.ceil(mh / 7);
  for (let i = 0; i < 800; i++) {
    if (![2026, 2027].includes(d.getUTCFullYear())) return '';
    if (workday(d) && --count === 0) return iso(d);
    d = addDays(d, 1);
  }
  return '';
}

export function rateFor(
  name: string,
  costData: CostData | null,
  memberMaster?: Record<string, MemberMasterEntry> | null
): number | null {
  if (!costData) return null;
  const rates = Array.isArray(costData.rates) ? costData.rates : [];
  const rankRates = Array.isArray(costData.rankRates) ? costData.rankRates : [];
  const memberRanks = Array.isArray(costData.memberRanks) ? costData.memberRanks : [];

  const entry = findMemberEntry(name, memberMaster);
  const candidateCompacts = memberCompactVariants(name);
  if (entry) {
    const manCompact = compactName(entry.manNo);
    candidateCompacts.add(manCompact);
    if (entry.name) {
      for (const nv of memberCompactVariants(entry.name)) {
        candidateCompacts.add(nv);
        candidateCompacts.add(`${manCompact}${nv}`);
      }
    }
  }
  const matches = (target: string) => candidateCompacts.has(compactName(target));

  const direct = rates.find((x) => matches(x.member));
  if (direct && Number.isFinite(+direct.hourlyRate) && +direct.hourlyRate >= 0) {
    return +direct.hourlyRate;
  }
  const rank = memberRanks.find((x) => matches(x.member))?.rank;
  if (!rank) return null;
  const rate = rankRates.find((x) => norm(String(x.rank)) === norm(String(rank)));
  return rate && Number.isFinite(+rate.hourlyRate) && +rate.hourlyRate >= 0
    ? +rate.hourlyRate
    : null;
}

export function targetIssue(
  a: PlanActivity,
  x: PlanAllocation,
  projectContracts: Record<string, ContractType>,
  costData: CostData | null,
  memberMaster?: Record<string, MemberMasterEntry> | null
): string {
  const contract = projectContracts[String(a.project || '').trim()] || '';
  if (!x.member) return '担当者未選択';
  if (contract !== 'RB' && contract !== 'LS') {
    return 'Projectの契約形態（RB/LS）が未設定';
  }
  if (contract === 'LS' && !costData) {
    return '単価ファイルを読み込めません（管理者が換算してください）';
  }
  if (contract === 'LS' && !(rateFor(x.member, costData, memberMaster)! > 0)) {
    return '担当者のランク・単価が未登録: ' + formatMemberLabel(x.member, memberMaster);
  }
  return '';
}

export function targetFor(
  a: PlanActivity,
  x: PlanAllocation,
  projectContracts: Record<string, ContractType>,
  costData: CostData | null,
  memberMaster?: Record<string, MemberMasterEntry> | null
): number | null {
  if (targetIssue(a, x, projectContracts, costData, memberMaster)) return null;
  const estimate = Number(a.total);
  if (!Number.isFinite(estimate) || estimate < 0) return null;
  const contract = projectContracts[String(a.project || '').trim()];
  if (contract === 'RB') return estimate;
  const r = rateFor(x.member, costData, memberMaster);
  if (!r || r <= 0) return null;
  return Math.floor((estimate * LS_BASE_RATE) / r);
}

export function normalizePlanActivities(activities: PlanActivity[]): {
  normalized: PlanActivity[];
  nextId: number;
} {
  let maxId = Math.max(0, ...activities.map((a) => Number(a.id) || 0));
  const out: PlanActivity[] = [];
  for (const a of activities) {
    const section = String(a.section || '').trim();
    const status = normalizeActivityStatus(a.status);
    const xs =
      Array.isArray(a.allocations) && a.allocations.length
        ? a.allocations
        : [{ member: '', mh: Number(a.total) || 0 }];
    if (xs.length > 1) {
      for (const x of xs) {
        const n = Number(x.mh) || 0;
        out.push({
          ...a,
          id: ++maxId,
          section,
          status,
          total: n,
          allocations: [{ member: x.member || '', mh: n }],
        });
      }
    } else {
      const id = Number(a.id) || ++maxId;
      out.push({
        ...a,
        id,
        section,
        status,
        total: Number(a.total) || 0,
        start: a.start || '',
        allocations: [{ member: xs[0].member || '', mh: Number(a.total) || 0 }],
      });
    }
  }
  return { normalized: out, nextId: maxId + 1 };
}

export function dailyDates(month: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(month)) return [];
  const [y, m] = month.split('-').map(Number);
  if (m < 1 || m > 12) return [];
  const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: len }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export function dailyKey(
  month: string,
  dailySection: string,
  name: string,
  date: string
): string {
  return JSON.stringify([month, dailySection, name, date]);
}

export function dailySectionMap(
  actuals: ActualRow[],
  memberMaster?: Record<string, MemberMasterEntry> | null
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const [key, entry] of Object.entries(memberMaster || {})) {
    const sec = norm(entry.section);
    if (!sec) continue;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(sec);
  }
  for (const r of actuals) {
    const name = resolveMemberKey(r.manNo || r.member, memberMaster);
    const sec = String(r.section || '').trim();
    if (!name || !sec) continue;
    if (!map.has(name)) map.set(name, new Set());
    map.get(name)!.add(sec);
  }
  return map;
}

export function dailyActivitySection(
  a: PlanActivity,
  member: string,
  map: Map<string, Set<string>>,
  memberMaster?: Record<string, MemberMasterEntry> | null
): string {
  const entry = findMemberEntry(member, memberMaster);
  if (entry?.section && norm(entry.section)) return norm(entry.section);
  const key = resolveMemberKey(member, memberMaster);
  const known = map.get(key) || map.get(member);
  if (known && known.size === 1) return [...known][0];
  const explicit = String(a.section || '').trim();
  if (explicit) return explicit;
  return '__unset__';
}

export function effectiveActivityMonth(a: Pick<PlanActivity, 'month' | 'start'>): string {
  const m = norm(a.month);
  if (/^(20\d{2})-(0[1-9]|1[0-2])$/.test(m)) return m;
  if (a.start && dateVal(a.start)) return a.start.slice(0, 7);
  return m;
}

export function planActivitiesToTargetRows(params: {
  planActivities: PlanActivity[];
  projectContracts: Record<string, ContractType>;
  costData: CostData | null;
  memberMaster?: Record<string, MemberMasterEntry> | null;
  fallbackToEstimate?: boolean;
}): TargetRow[] {
  const {
    planActivities,
    projectContracts,
    costData,
    memberMaster,
    fallbackToEstimate = true,
  } = params;
  const rows: TargetRow[] = [];
  for (const a of planActivities) {
    const m = effectiveActivityMonth(a);
    if (!m || !a.project.trim() || !a.activity.trim()) continue;
    const finish = scheduleFinish(a.start, a.total);
    const status = normalizeActivityStatus(a.status);
    for (const x of a.allocations) {
      if (!x.member) continue;
      const memberKey = resolveMemberKey(x.member, memberMaster);
      const converted = targetFor(a, x, projectContracts, costData, memberMaster);
      const issue = targetIssue(a, x, projectContracts, costData, memberMaster);
      if (converted !== null) {
        rows.push({
          month: m,
          project: a.project,
          activity: a.activity,
          member: memberKey,
          mh: converted,
          sourcePlanId: a.id,
          estimateMh: a.total,
          status,
          start: a.start,
          finish,
          section: a.section,
          unconverted: false,
        });
      } else if (fallbackToEstimate) {
        rows.push({
          month: m,
          project: a.project,
          activity: a.activity,
          member: memberKey,
          mh: Number(x.mh ?? a.total) || 0,
          sourcePlanId: a.id,
          estimateMh: a.total,
          status,
          start: a.start,
          finish,
          section: a.section,
          unconverted: true,
          issueNote: issue,
        });
      }
    }
  }
  return rows;
}

export function mergeTargetsWithPlanning(params: {
  csvTargets: TargetRow[];
  planActivities: PlanActivity[];
  projectContracts: Record<string, ContractType>;
  costData: CostData | null;
  memberMaster?: Record<string, MemberMasterEntry> | null;
  autoSync: boolean;
  fallbackToEstimate?: boolean;
}): TargetRow[] {
  const {
    csvTargets,
    planActivities,
    projectContracts,
    costData,
    memberMaster,
    autoSync,
    fallbackToEstimate = true,
  } = params;
  if (!autoSync) return csvTargets;
  const planRows = planActivitiesToTargetRows({
    planActivities,
    projectContracts,
    costData,
    memberMaster,
    fallbackToEstimate,
  });
  if (!planRows.length) return csvTargets;

  const planActivityKeys = new Set(
    planRows.map((r) => JSON.stringify([r.month, r.project, r.activity]))
  );
  const retainedCsv = csvTargets.filter(
    (r) => !planActivityKeys.has(JSON.stringify([r.month, r.project, r.activity]))
  );
  return [...planRows, ...retainedCsv];
}

export function computeDailyPlan(params: {
  month: string;
  selectedSection: string;
  planActivities: PlanActivity[];
  actuals: ActualRow[];
  people: string[];
  projectContracts: Record<string, ContractType>;
  costData: CostData | null;
  memberMaster?: Record<string, MemberMasterEntry> | null;
  fallbackToEstimate?: boolean;
}): {
  month: string;
  dates: string[];
  result: Map<string, Record<string, number>>;
} {
  const {
    month,
    selectedSection,
    planActivities,
    actuals,
    people,
    projectContracts,
    costData,
    memberMaster,
    fallbackToEstimate = true,
  } = params;
  const dates = dailyDates(month);
  const sectionMap = dailySectionMap(actuals, memberMaster);
  const result = new Map<string, Record<string, number>>();

  if (!selectedSection) {
    for (const name of people) result.set(name, {});
  } else {
    for (const [name, secs] of sectionMap) {
      if (secs.has(selectedSection)) result.set(name, {});
    }
    for (const a of planActivities) {
      for (const x of a.allocations) {
        if (
          x.member &&
          dailyActivitySection(a, x.member, sectionMap, memberMaster) === selectedSection
        ) {
          result.set(resolveMemberKey(x.member, memberMaster), {});
        }
      }
    }
  }

  const jobs: { member: string; start: string; mh: number; id: number }[] = [];
  for (const a of planActivities) {
    const st = normalizeActivityStatus(a.status);
    if (st === 'Close' || st === 'HOLD') continue;
    if (!a.start || !dateVal(a.start)) continue;
    for (const x of a.allocations) {
      if (
        selectedSection &&
        dailyActivitySection(a, x.member, sectionMap, memberMaster) !== selectedSection
      ) {
        continue;
      }
      if (x.member && Number.isFinite(+x.mh) && +x.mh > 0) {
        const converted = targetFor(a, x, projectContracts, costData, memberMaster);
        const mh = converted !== null ? converted : fallbackToEstimate ? Number(x.mh) || 0 : 0;
        jobs.push({
          member: resolveMemberKey(x.member, memberMaster),
          start: a.start,
          mh,
          id: a.id,
        });
      }
    }
  }

  for (const job of jobs) {
    if (!result.has(job.member)) result.set(job.member, {});
    const row = result.get(job.member)!;
    let day = dateVal(job.start);
    let remaining = job.mh;
    for (let i = 0; i < 800 && remaining > 0.000001 && day; i++) {
      if (![2026, 2027].includes(day.getUTCFullYear())) break;
      if (workday(day)) {
        const key = iso(day);
        const assigned = Math.min(7, remaining);
        row[key] = (row[key] || 0) + assigned;
        remaining -= assigned;
      }
      day = new Date(day.getTime() + 86400000);
    }
  }

  return { month, dates, result };
}

export function rekeyWithMemberMaster(params: {
  memberMaster: Record<string, MemberMasterEntry>;
  targets: TargetRow[];
  actuals: ActualRow[];
  batches: ActualBatch[];
  planActivities: PlanActivity[];
  planMembers: string[];
  dailyOverrides: Record<string, number>;
}): {
  targets: TargetRow[];
  actuals: ActualRow[];
  batches: ActualBatch[];
  planActivities: PlanActivity[];
  planMembers: string[];
  dailyOverrides: Record<string, number>;
} {
  const { memberMaster, targets, actuals, batches, planActivities, planMembers, dailyOverrides } =
    params;

  const nextTargets = targets.map((r) => ({
    ...r,
    member: resolveMemberKey(r.member, memberMaster),
  }));

  const nextActuals = actuals.map((r) => {
    const key = resolveMemberKey(r.manNo || r.member, memberMaster);
    const entry = findMemberEntry(key, memberMaster);
    return {
      ...r,
      member: key,
      manNo: r.manNo || entry?.manNo,
      memberName: r.memberName || entry?.name || (r.member !== key ? r.member : undefined),
      section: r.section || entry?.section || '',
    };
  });

  const nextBatches = batches.map((b) => ({
    ...b,
    rows: b.rows.map((r) => {
      const key = resolveMemberKey(r.manNo || r.member, memberMaster);
      const entry = findMemberEntry(key, memberMaster);
      return {
        ...r,
        member: key,
        manNo: r.manNo || entry?.manNo,
        memberName: r.memberName || entry?.name || (r.member !== key ? r.member : undefined),
        section: r.section || entry?.section || '',
      };
    }),
  }));

  const nextPlanActivities = planActivities.map((a) => ({
    ...a,
    allocations: a.allocations.map((x) => ({
      ...x,
      member: x.member ? resolveMemberKey(x.member, memberMaster) : '',
    })),
  }));

  const nextPlanMembers = [
    ...new Set(planMembers.map((m) => resolveMemberKey(m, memberMaster)).filter(Boolean)),
  ];

  const nextDailyOverrides: Record<string, number> = {};
  for (const [k, val] of Object.entries(dailyOverrides)) {
    try {
      const parsed = JSON.parse(k);
      if (Array.isArray(parsed) && parsed.length === 4) {
        const [month, sec, name, date] = parsed;
        const nextKey = JSON.stringify([
          month,
          sec,
          resolveMemberKey(name, memberMaster),
          date,
        ]);
        nextDailyOverrides[nextKey] = val;
        continue;
      }
    } catch {
      // keep original key
    }
    nextDailyOverrides[k] = val;
  }

  return {
    targets: nextTargets,
    actuals: nextActuals,
    batches: nextBatches,
    planActivities: nextPlanActivities,
    planMembers: nextPlanMembers,
    dailyOverrides: nextDailyOverrides,
  };
}

export function downloadCsv(filename: string, values: (string | number)[][]): void {
  const text =
    '\uFEFF' +
    values
      .map((row) => row.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(','))
      .join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJS(filename: string, globalName: string, data: unknown): void {
  const text = `window.${globalName} = ${JSON.stringify(data, null, 2)};\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function getDemoData(): { targets: TargetRow[]; actuals: ActualRow[] } {
  const targets: TargetRow[] = (
    [
      ['2026-12', 'AUK19', 'Cable schedule', '猶原　拓海', 50],
      ['2026-12', 'AUK19', 'MTO集計', '猶原　拓海', 30],
      ['2026-12', 'AUK19', 'Lighting Layout', '加藤　雅康', 40],
      ['2026-12', 'CC_1000_010', 'Loading Data', '猶原　拓海', 100],
      ['2026-12', 'CC_1000_010', '3D Model Input', '加藤　雅康', 60],
      ['2026-11', 'AUK19', 'Cable schedule', '猶原　拓海', 90],
    ] as [string, string, string, string, number][]
  ).map(([month, project, activity, member, mh]) => ({
    month,
    project,
    activity,
    member,
    mh,
  }));

  const actuals: ActualRow[] = (
    [
      ['2026-12-02', '猶原　拓海', 'AUK19', 'AUK19E20-A0-TEST', 25],
      ['2026-12-09', '猶原　拓海', 'AUK19', 'AUK19E20-A0-TEST', 35],
      ['2026-12-15', '猶原　拓海', 'AUK19', 'AUK19E20-A0-OTHER', 30],
      ['2026-12-16', '加藤　雅康', 'AUK19', 'AUK19E20-A0-TEST', 35],
      ['2026-12-17', '猶原　拓海', 'CC_1000_010', '10102', 65],
      ['2026-12-10', '加藤　雅康', 'CC_1000_010', '10102', 25],
      ['2026-11-12', '猶原　拓海', 'AUK19', 'AUK19E20-A0-TEST', 30],
    ] as [string, string, string, string, number][]
  ).map(([day, member, project, job, mh]) => ({
    date: dateVal(day)!,
    day,
    month: day.slice(0, 7),
    member,
    project,
    job,
    mh,
    section: '0E25',
  }));

  return { targets, actuals };
}

export function buildPublicPayload(params: {
  targets: TargetRow[];
  actuals: ActualRow[];
  planMembers: string[];
  planActivities: PlanActivity[];
  memberMaster: Record<string, MemberMasterEntry>;
  projectNames: Record<string, string>;
  projectContracts: Record<string, ContractType>;
  hiddenProjectMaster: Set<string>;
}): PublicDataPayload {
  const {
    targets,
    actuals,
    planMembers,
    planActivities,
    memberMaster,
    projectNames,
    projectContracts,
    hiddenProjectMaster,
  } = params;
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    targets: targets.map((r) => ({
      month: r.month,
      project: r.project,
      activity: r.activity,
      member: r.member,
      mh: r.mh,
    })),
    actuals: actuals.map((r) => ({
      day: iso(r.date),
      month: r.month,
      member: r.member,
      ...(r.manNo ? { manNo: r.manNo } : {}),
      ...(r.memberName ? { memberName: r.memberName } : {}),
      project: r.project,
      section: r.section,
      job: r.job,
      mh: r.mh,
    })),
    members: [
      ...new Set([
        ...Object.keys(memberMaster),
        ...targets.map((r) => r.member),
        ...actuals.map((r) => r.member),
        ...planMembers,
      ]),
    ],
    memberMaster: { ...memberMaster },
    planning: {
      activities: planActivities,
      members: planMembers,
    },
    projectNames: { ...projectNames },
    projectContracts: { ...projectContracts },
    hiddenProjectMaster: [...hiddenProjectMaster],
  };
}

export function serializeBatchesForBackup(
  targets: TargetRow[],
  batches: ActualBatch[],
  targetName: string
) {
  return {
    version: 1,
    targets,
    batches,
    files: { target: targetName },
  };
}
