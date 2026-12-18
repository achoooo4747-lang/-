import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Link2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ActivityStatus,
  ActualBatch,
  ActualRow,
  ContractType,
  GroupMode,
  MemberMasterEntry,
  PlanActivity,
  TargetRow,
  WeeklyGroupMode,
} from '../types';
import {
  ACTIVITY_STATUSES,
  addDays,
  dateVal,
  displayMemberName,
  downloadCsv,
  formatMemberLabel,
  iso,
  monthWeeks,
  nf,
  normalizeActivityStatus,
  projectColors,
  reportWeeks,
  resolveMemberSection,
  sortCloseToBottom,
} from '../utils/mhLogic';
import { ProjectChip } from './ProjectChip';
import type { ModalConfig } from './ConfirmModal';

const STATUS_SELECT_CLASS: Record<ActivityStatus, string> = {
  Open: 'border-sky-300 bg-sky-50 text-sky-800 font-semibold',
  Ongoing: 'border-emerald-300 bg-emerald-50 text-emerald-800 font-semibold',
  HOLD: 'border-amber-300 bg-amber-50 text-amber-800 font-semibold',
  Close: 'border-slate-300 bg-slate-100 text-slate-600 font-semibold',
};

interface DashboardPanelProps {
  targets: TargetRow[];
  actuals: ActualRow[];
  batches: ActualBatch[];
  files: { target: string; actual: string };
  statusMsg: { text: string; error: boolean };
  selectedMonth: string;
  setSelectedMonth: (m: string) => void;
  selectedSection: string;
  setSelectedSection: (s: string) => void;
  selectedMember: string;
  setSelectedMember: (m: string) => void;
  selectedProject: string;
  setSelectedProject: (p: string) => void;
  groupMode: GroupMode;
  setGroupMode: (g: GroupMode) => void;
  chosen: { member: string; project: string } | null;
  setChosen: (c: { member: string; project: string } | null) => void;
  weeklyPeriod: string;
  setWeeklyPeriod: (p: string) => void;
  weeklyGroup: WeeklyGroupMode;
  setWeeklyGroup: (g: WeeklyGroupMode) => void;
  planActivities: PlanActivity[];
  autoSyncPlanning: boolean;
  setAutoSyncPlanning: (v: boolean) => void;
  fallbackEstimateMh: boolean;
  setFallbackEstimateMh: (v: boolean) => void;
  projectNames: Record<string, string>;
  projectContracts: Record<string, ContractType>;
  hiddenProjectMaster: Set<string>;
  memberMaster: Record<string, MemberMasterEntry>;
  onUploadCsv: (file: File, kind: 'target' | 'actual') => Promise<void>;
  onUploadMemberListCsv: (file: File) => Promise<void>;
  onDemo: () => void;
  onDownloadBackup: () => void;
  onRestoreBackup: (file: File) => Promise<void>;
  onClearActuals: () => void;
  onUpdateProjectName: (code: string, name: string) => void;
  onClearProjectName: (code: string) => void;
  onUpdateProjectContract: (code: string, contract: ContractType) => void;
  onDeleteProjectMaster: (code: string) => void;
  onAddProjectMaster: (code: string) => void;
  onNavigateToPlanningActivity: (planId: number) => void;
  onQuickUpdatePlanActivity: (
    planId: number,
    patch: { total?: number; start?: string; member?: string; status?: ActivityStatus }
  ) => void;
  onAddPlanFromDashboard: (month: string, project?: string, member?: string) => void;
  onSendCsvTargetToPlanning: (row: TargetRow) => void;
  onPublishPublicData: (sourceLabel?: string) => void;
  openModal: (cfg: ModalConfig) => void;
}

export function DashboardPanel({
  targets,
  actuals,
  batches,
  files,
  statusMsg,
  selectedMonth,
  setSelectedMonth,
  selectedSection,
  setSelectedSection,
  selectedMember,
  setSelectedMember,
  selectedProject,
  setSelectedProject,
  groupMode,
  setGroupMode,
  chosen,
  setChosen,
  weeklyPeriod,
  setWeeklyPeriod,
  weeklyGroup,
  setWeeklyGroup,
  planActivities,
  autoSyncPlanning,
  setAutoSyncPlanning,
  fallbackEstimateMh,
  setFallbackEstimateMh,
  projectNames,
  projectContracts,
  hiddenProjectMaster,
  memberMaster,
  onUploadCsv,
  onUploadMemberListCsv,
  onDemo,
  onDownloadBackup,
  onRestoreBackup,
  onClearActuals,
  onUpdateProjectName,
  onClearProjectName,
  onUpdateProjectContract,
  onDeleteProjectMaster,
  onAddProjectMaster,
  onNavigateToPlanningActivity,
  onQuickUpdatePlanActivity,
  onAddPlanFromDashboard,
  onSendCsvTargetToPlanning,
  onPublishPublicData,
  openModal,
}: DashboardPanelProps) {
  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [dragTarget, setDragTarget] = useState(false);
  const [dragActual, setDragActual] = useState(false);
  const [dragMember, setDragMember] = useState(false);
  const [projectMapMsg, setProjectMapMsg] = useState('');
  const [activityStatusFilter, setActivityStatusFilter] = useState('');

  const targetInputRef = useRef<HTMLInputElement>(null);
  const actualInputRef = useRef<HTMLInputElement>(null);
  const memberInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const sections = useMemo(
    () =>
      [
        ...new Set(
          [
            ...Object.values(memberMaster).map((m) => String(m.section || '').trim()),
            ...actuals.map((r) => r.section),
            ...planActivities.map((a) => String(a.section || '').trim()),
          ].filter(Boolean)
        ),
      ].sort(),
    [memberMaster, actuals, planActivities]
  );

  const allowedMember = (name: string) => {
    if (!selectedSection) return true;
    const resolvedSec = resolveMemberSection(name, memberMaster, actuals);
    if (resolvedSec === selectedSection) return true;
    return (
      actuals.some((r) => r.section === selectedSection && r.member === name) ||
      planActivities.some(
        (a) =>
          String(a.section || '').trim() === selectedSection &&
          a.allocations.some((x) => x.member === name)
      )
    );
  };

  const months = useMemo(
    () => [...new Set([...targets, ...actuals].map((r) => r.month))].sort().reverse(),
    [targets, actuals]
  );

  const activeMonth = months.includes(selectedMonth) ? selectedMonth : months[0] || '';

  const monthFilteredSource = useMemo(
    () => [...targets, ...actuals].filter((r) => r.month === activeMonth && allowedMember(r.member)),
    [targets, actuals, activeMonth, selectedSection, memberMaster]
  );

  const memberOptions = useMemo(
    () =>
      [...new Set(monthFilteredSource.map((r) => r.member))].sort((a, b) =>
        formatMemberLabel(a, memberMaster).localeCompare(formatMemberLabel(b, memberMaster), 'ja')
      ),
    [monthFilteredSource, memberMaster]
  );

  const projectOptions = useMemo(
    () => [...new Set(monthFilteredSource.map((r) => r.project))].sort((a, b) => a.localeCompare(b, 'ja')),
    [monthFilteredSource]
  );

  const periods = useMemo(() => monthWeeks(activeMonth), [activeMonth]);

  const matchRow = (r: { month: string; member: string; project: string }) =>
    r.month === activeMonth &&
    allowedMember(r.member) &&
    (!selectedMember || r.member === selectedMember) &&
    (!selectedProject || r.project === selectedProject);

  const summaryRows = useMemo(() => {
    if (!periods.length) return [];
    const map = new Map<
      string,
      {
        member: string;
        project: string;
        target: number;
        actual: number;
        weeks: number[];
      }
    >();

    const getEntry = (r: { member: string; project: string }) => {
      const key = JSON.stringify(
        groupMode === 'member'
          ? [r.member, '']
          : groupMode === 'project'
            ? ['', r.project]
            : [r.member, r.project]
      );
      if (!map.has(key)) {
        map.set(key, {
          member: groupMode === 'project' ? 'すべて' : r.member,
          project: groupMode === 'member' ? 'すべて' : r.project,
          target: 0,
          actual: 0,
          weeks: Array(periods.length).fill(0),
        });
      }
      return map.get(key)!;
    };

    targets.filter(matchRow).forEach((r) => {
      getEntry(r).target += r.mh;
    });

    actuals.filter(matchRow).forEach((r) => {
      const e = getEntry(r);
      e.actual += r.mh;
      const wi = periods.findIndex((w) => r.date >= w.start && r.date <= w.end);
      if (wi >= 0) e.weeks[wi] += r.mh;
    });

    return [...map.values()].sort((a, b) =>
      groupMode === 'projectMember'
        ? a.project.localeCompare(b.project, 'ja') || a.member.localeCompare(b.member, 'ja')
        : a.member.localeCompare(b.member, 'ja') || a.project.localeCompare(b.project, 'ja')
    );
  }, [targets, actuals, periods, activeMonth, selectedSection, selectedMember, selectedProject, groupMode]);

  const visibleProjects = useMemo(
    () =>
      [
        ...new Set(
          [...targets, ...actuals]
            .filter(
              (r) =>
                r.month === activeMonth &&
                allowedMember(r.member) &&
                (!selectedMember || r.member === selectedMember)
            )
            .map((r) => r.project)
        ),
      ].sort((a, b) => a.localeCompare(b, 'ja')),
    [targets, actuals, activeMonth, selectedSection, selectedMember]
  );

  const totals = useMemo(() => {
    const limit = 80;
    let target = 0;
    let actual = 0;
    let over = 0;
    let warn = 0;
    for (const r of summaryRows) {
      target += r.target;
      actual += r.actual;
      const rate = r.target ? (100 * r.actual) / r.target : null;
      if (rate !== null) {
        if (rate > 100) over++;
        else if (rate >= limit) warn++;
      }
    }
    return { target, actual, remain: target - actual, over, warn };
  }, [summaryRows]);

  const isChosen = (r: { member: string; project: string }) => {
    if (!chosen) return true;
    if (groupMode === 'member') return r.member === chosen.member;
    if (groupMode === 'project') return r.project === chosen.project;
    return r.member === chosen.member && r.project === chosen.project;
  };

  const activityDetail = useMemo(
    () => targets.filter((r) => matchRow(r) && isChosen(r)),
    [targets, activeMonth, selectedSection, selectedMember, selectedProject, chosen, groupMode]
  );

  const filteredActivityDetail = useMemo(() => {
    const filtered = !activityStatusFilter
      ? activityDetail
      : activityDetail.filter((r) => {
          const st = normalizeActivityStatus(r.status);
          if (activityStatusFilter === '__active__') return st !== 'Close';
          return st === activityStatusFilter;
        });
    return sortCloseToBottom(filtered);
  }, [activityDetail, activityStatusFilter]);

  const jobDetail = useMemo(() => {
    const map = new Map<
      string,
      { member: string; project: string; job: string; actual: number; weeks: number[] }
    >();
    actuals
      .filter((r) => matchRow(r) && isChosen(r))
      .forEach((r) => {
        const jobName = r.job || '（未設定）';
        const k = JSON.stringify([r.member, r.project, jobName]);
        if (!map.has(k)) {
          map.set(k, {
            member: r.member,
            project: r.project,
            job: jobName,
            actual: 0,
            weeks: Array(periods.length).fill(0),
          });
        }
        const j = map.get(k)!;
        j.actual += r.mh;
        const wi = periods.findIndex((w) => r.date >= w.start && r.date <= w.end);
        if (wi >= 0) j.weeks[wi] += r.mh;
      });
    return [...map.values()].sort(
      (a, b) => a.member.localeCompare(b.member, 'ja') || a.project.localeCompare(b.project, 'ja')
    );
  }, [actuals, periods, activeMonth, selectedSection, selectedMember, selectedProject, chosen, groupMode]);

  const weekStarts = useMemo(() => reportWeeks(actuals), [actuals]);
  const activeWeeklyPeriod = useMemo(() => {
    const isoList = weekStarts.map(iso);
    return isoList.includes(weeklyPeriod) ? weeklyPeriod : isoList[0] || '';
  }, [weekStarts, weeklyPeriod]);

  const weeklyData = useMemo(() => {
    const start = dateVal(activeWeeklyPeriod);
    const end = start ? addDays(start, 6) : null;
    const monday = start ? addDays(start, 9) : null;
    const month1 = start ? iso(start).slice(0, 7) : '—';
    const month2 = end ? iso(end).slice(0, 7) : '—';
    const different = month1 !== month2;

    const map = new Map<
      string,
      { project: string; member: string; first: number; second: number; total: number }
    >();
    if (start && end) {
      for (const r of actuals) {
        if (
          r.date < start ||
          r.date > end ||
          !allowedMember(r.member) ||
          (selectedMember && r.member !== selectedMember) ||
          (selectedProject && r.project !== selectedProject)
        ) {
          continue;
        }
        const key = JSON.stringify(
          weeklyGroup === 'project'
            ? [r.project, '']
            : weeklyGroup === 'member'
              ? [r.member, '']
              : [r.project, r.member]
        );
        if (!map.has(key)) {
          map.set(key, {
            project: weeklyGroup === 'member' ? 'すべて' : r.project,
            member: weeklyGroup === 'project' ? 'すべて' : r.member,
            first: 0,
            second: 0,
            total: 0,
          });
        }
        const o = map.get(key)!;
        o.total += r.mh;
        if (r.month === month1) o.first += r.mh;
        else o.second += r.mh;
      }
    }

    const rows = [...map.values()].sort((a, b) =>
      weeklyGroup === 'member'
        ? a.member.localeCompare(b.member, 'ja')
        : a.project.localeCompare(b.project, 'ja') || a.member.localeCompare(b.member, 'ja')
    );

    const sum = rows.reduce(
      (acc, r) => ({
        first: acc.first + r.first,
        second: acc.second + r.second,
        total: acc.total + r.total,
      }),
      { first: 0, second: 0, total: 0 }
    );

    return { start, end, monday, month1, month2, different, rows, sum };
  }, [actuals, activeWeeklyPeriod, weeklyGroup, selectedSection, selectedMember, selectedProject]);

  const masterCodes = useMemo(
    () =>
      [
        ...new Set(
          [
            ...Object.keys(projectNames),
            ...targets.map((r) => r.project),
            ...actuals.map((r) => r.project),
            ...planActivities.map((a) => a.project),
          ].filter((code) => code && !hiddenProjectMaster.has(code))
        ),
      ].sort((a, b) => a.localeCompare(b, 'ja')),
    [projectNames, targets, actuals, planActivities, hiddenProjectMaster]
  );

  const projectDisplay = (id: string) => {
    const name = projectNames[id] || '';
    return id + (name ? ` / ${name}` : '');
  };

  const handleExportSummary = () => {
    const values: (string | number)[][] = [
      [
        ...(groupMode === 'projectMember' ? ['Project', 'メンバー'] : ['メンバー', 'Project']),
        '目標Total MH',
        '実績Total MH（月累計）',
        ...periods.map((_, i) => `${i + 1}W`),
        '残MH',
        '消化率(%)',
      ],
      ...summaryRows.map((r) => {
        const mLabel = formatMemberLabel(r.member, memberMaster);
        return [
          ...(groupMode === 'projectMember' ? [r.project, mLabel] : [mLabel, r.project]),
          r.target,
          r.actual,
          ...r.weeks,
          r.target - r.actual,
          r.target ? Number(((100 * r.actual) / r.target).toFixed(1)) : '',
        ];
      }),
    ];
    downloadCsv(`Project_MH_${activeMonth}.csv`, values);
  };

  const handleExportWeekly = () => {
    if (!activeWeeklyPeriod || !weeklyData.end || !weeklyData.monday) {
      openModal({
        kind: 'alert',
        title: '週次CSV出力',
        message: '報告対象週のデータがありません。',
      });
      return;
    }
    const start = activeWeeklyPeriod;
    const end = iso(weeklyData.end);
    const monday = iso(weeklyData.monday);
    const vals: (string | number)[][] = [
      [
        '報告日',
        '週開始日',
        '週終了日',
        'Section',
        'Project（ID8）',
        'メンバー',
        `${weeklyData.month1} MH`,
        weeklyData.month2 === weeklyData.month1 ? 'その他月 MH' : `${weeklyData.month2} MH`,
        '週間実績MH',
      ],
      ...weeklyData.rows.map((r) => [
        monday,
        start,
        end,
        selectedSection || 'すべて',
        weeklyGroup === 'member' ? formatMemberLabel(r.project, memberMaster) : r.project,
        weeklyGroup === 'project' || weeklyGroup === 'member'
          ? 'すべて'
          : formatMemberLabel(r.member, memberMaster),
        r.first,
        r.second,
        r.total,
      ]),
    ];
    downloadCsv(`Weekly_MH_Report_${start}_${end}.csv`, vals);
  };

  return (
    <div className="space-y-4">
      {/* ① CSV読み込み・バックアップ（コンパクト常駐バー + 展開ドロワー） */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setCsvDrawerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-bold text-slate-800 hover:bg-slate-100"
            >
              {csvDrawerOpen ? (
                <ChevronDown className="h-4 w-4 text-slate-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-500" />
              )}
              <span>① CSV読込・履歴・バックアップ</span>
            </button>
            <span className="text-xs text-slate-500 font-mono-num">
              目標: <strong className="text-slate-700">{files.target}</strong> ({targets.length}行)
              <span className="mx-2 text-slate-300">/</span>
              実績: <strong className="text-slate-700">{files.actual}</strong> ({actuals.length}行)
              <span className="mx-2 text-slate-300">/</span>
              メンバー: <strong className="text-slate-700">{Object.keys(memberMaster).length}名</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={targetInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onUploadCsv(f, 'target');
              }}
            />
            <input
              ref={actualInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onUploadCsv(f, 'actual');
              }}
            />
            <input
              ref={memberInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onUploadMemberListCsv(f);
              }}
            />
            <button
              type="button"
              onClick={() => targetInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-[#2459ac]" />
              目標CSV読込
            </button>
            <button
              type="button"
              onClick={() => actualInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-[#2459ac]" />
              実績CSV読込
            </button>
            <button
              type="button"
              onClick={() => memberInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-[#1d488c] hover:bg-blue-100"
            >
              <Upload className="h-3.5 w-3.5 text-[#2459ac]" />
              メンバーCSV読込
            </button>
            <button
              type="button"
              onClick={onDownloadBackup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              JSONバックアップ
            </button>
            <button
              type="button"
              onClick={() =>
                openModal({
                  kind: 'confirm',
                  title: 'サンプル表示に戻す',
                  message: 'サンプル表示に切り替えます。保存済みデータは維持されます。',
                  confirmLabel: '切り替える',
                  onConfirm: onDemo,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              サンプルに戻す
            </button>
          </div>
        </div>

        {statusMsg.text ? (
          <div
            aria-live="polite"
            className={`border-t px-4 py-2 text-xs whitespace-pre-wrap ${
              statusMsg.error
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
            }`}
          >
            {statusMsg.text}
          </div>
        ) : null}

        {csvDrawerOpen ? (
          <div className="space-y-4 border-t border-slate-200 p-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget(true);
                }}
                onDragLeave={() => setDragTarget(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget(false);
                  const list = [...e.dataTransfer.files].filter((f) =>
                    f.name.toLowerCase().endsWith('.csv')
                  );
                  if (list[0]) void onUploadCsv(list[0], 'target');
                }}
                className={`rounded-xl border-2 border-dashed p-4 transition ${
                  dragTarget
                    ? 'border-[#2459ac] bg-blue-50'
                    : 'border-slate-300 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-slate-800">目標CSV（target.csv）</strong>
                  <button
                    type="button"
                    onClick={() => targetInputRef.current?.click()}
                    className="rounded-md bg-[#2459ac] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d488c]"
                  >
                    ファイル選択
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  ドラッグ&ドロップ可 ｜ 列: 対象月, Project, Activity, メンバー, 目標MH
                </p>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActual(true);
                }}
                onDragLeave={() => setDragActual(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActual(false);
                  const list = [...e.dataTransfer.files].filter((f) =>
                    f.name.toLowerCase().endsWith('.csv')
                  );
                  if (list.length > 1) {
                    openModal({
                      kind: 'alert',
                      title: '実績CSV',
                      message: '実績CSVは1ファイルだけ選択してください。',
                    });
                    return;
                  }
                  if (list[0]) void onUploadCsv(list[0], 'actual');
                }}
                className={`rounded-xl border-2 border-dashed p-4 transition ${
                  dragActual
                    ? 'border-[#2459ac] bg-blue-50'
                    : 'border-slate-300 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-slate-800">実績CSV（actual.csv）</strong>
                  <button
                    type="button"
                    onClick={() => actualInputRef.current?.click()}
                    className="rounded-md bg-[#2459ac] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d488c]"
                  >
                    ファイル選択
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  実システム形式（ID8 / Man No. / Group Code）または簡易形式（1ファイルのみ）
                </p>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragMember(true);
                }}
                onDragLeave={() => setDragMember(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragMember(false);
                  const list = [...e.dataTransfer.files].filter((f) =>
                    f.name.toLowerCase().endsWith('.csv')
                  );
                  if (list[0]) void onUploadMemberListCsv(list[0]);
                }}
                className={`rounded-xl border-2 border-dashed p-4 transition ${
                  dragMember
                    ? 'border-[#2459ac] bg-blue-50'
                    : 'border-slate-300 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-slate-800">
                    メンバーList CSV（週次登録）
                  </strong>
                  <button
                    type="button"
                    onClick={() => memberInputRef.current?.click()}
                    className="rounded-md bg-[#2459ac] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d488c]"
                  >
                    ファイル選択
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  列: Man No., Name（任意: Section）。Man No.をキーにし「Man No. 名前」で表示します（現在 {Object.keys(memberMaster).length}名）。
                </p>
              </div>
            </div>

            {Object.keys(memberMaster).length > 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                <div className="mb-1.5 font-semibold text-slate-700">
                  登録済みメンバーマスタ（{Object.keys(memberMaster).length}名 / Man No.キー）
                </div>
                <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                  {Object.values(memberMaster)
                    .sort((a, b) => a.manNo.localeCompare(b.manNo, 'ja'))
                    .map((m) => (
                      <span
                        key={m.manNo}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 font-mono-num text-[11px] text-slate-700"
                      >
                        {m.manNo} {displayMemberName(m.name)}
                        {m.section ? <span className="text-slate-400">({m.section})</span> : null}
                      </span>
                    ))}
                </div>
              </div>
            ) : null}

            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
              <strong>実績CSVは既存期間を差し替えて統合</strong>します。同じ月内の土曜～金曜の週区分を丸ごと置換し、別期間は保持します。週の一部しか入っていないCSVを読み込むと、その週の残りの明細は消えるため、更新対象週は全明細を含めてください。目標CSVも最新内容に置換します。
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800">更新CSVの履歴（今回のブラウザ内）</h3>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void onRestoreBackup(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  バックアップ復元（JSON）
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openModal({
                      kind: 'confirm',
                      title: '実績CSVの削除',
                      message: '現在の実績CSVを削除しますか？（目標CSVは残ります）',
                      confirmLabel: '削除する',
                      danger: true,
                      onConfirm: onClearActuals,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  実績CSVを削除
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[540px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2 text-left font-semibold">CSVファイル</th>
                    <th className="px-3 py-2 text-left font-semibold">対象期間</th>
                    <th className="px-3 py-2 text-right font-semibold">件数</th>
                    <th className="px-3 py-2 text-right font-semibold">状態</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.length ? (
                    batches.map((b, idx) => (
                      <tr key={idx} className="border-b border-slate-100">
                        <td className="px-3 py-2 font-medium text-slate-800">{b.name}</td>
                        <td className="px-3 py-2 font-mono-num text-slate-600">
                          {b.first} ～ {b.last}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                          {nf.format(b.rows.length)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-500">統合済み</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="px-3 py-5 text-center text-slate-400">
                        実績CSVは未登録です
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">
              UTF-8 / Shift_JIS（CP932）対応。ファイルはブラウザ内で処理し、外部へ送信しません。登録したデータは同じブラウザのローカルストレージに保存されます。
            </p>
          </div>
        ) : null}
      </section>

      {/* ② Project Total 予実管理一覧（表示条件・サマリーKPI・Projectフィルター・予実一覧を統合） */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="text-base font-bold text-slate-900">② Project Total 予実管理一覧</h2>
            {periods.length ? (
              <p className="text-xs text-slate-500 font-mono-num">
                {periods
                  .map((w, i) => `${i + 1}W: ${w.start.getUTCDate()}～${w.end.getUTCDate()}日`)
                  .join(' / ') + '（土曜～金曜、月境界で分割）'}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoSyncPlanning(!autoSyncPlanning)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                autoSyncPlanning
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-300 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
              title="Planningタブの変更を予実ダッシュボード・目標Activity内訳へ自動反映します"
            >
              <Link2 className="h-3.5 w-3.5" />
              Planning自動連携: {autoSyncPlanning ? 'ON' : 'OFF'}
            </button>
            {autoSyncPlanning ? (
              <button
                type="button"
                onClick={() => setFallbackEstimateMh(!fallbackEstimateMh)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  fallbackEstimateMh
                    ? 'border-blue-200 bg-blue-50 text-[#1d488c]'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
                title="LS案件で単価ファイル（cost_data.js）未読込の場合、全体MH（見積）を仮の目標MHとして集計に含めます"
              >
                単価未換算時の仮目標（見積MH）: {fallbackEstimateMh ? '使用' : '除外'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleExportSummary}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#2459ac]" />
              一覧をCSV出力
            </button>
          </div>
        </div>

        {/* 表示条件フィルター */}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            対象月
            <select
              value={activeMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value);
                setChosen(null);
              }}
              className="min-w-[130px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Section
            <select
              value={selectedSection}
              onChange={(e) => {
                setSelectedSection(e.target.value);
                setChosen(null);
              }}
              className="min-w-[130px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              <option value="">すべて</option>
              {sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            メンバー
            <select
              value={selectedMember}
              onChange={(e) => {
                setSelectedMember(e.target.value);
                setChosen(null);
              }}
              className="min-w-[170px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              <option value="">すべて</option>
              {memberOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMemberLabel(m, memberMaster)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Project
            <select
              value={selectedProject}
              onChange={(e) => {
                setSelectedProject(e.target.value);
                setChosen(null);
              }}
              className="min-w-[150px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              <option value="">すべて</option>
              {projectOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            集計フィルター
            <select
              value={groupMode}
              onChange={(e) => {
                setGroupMode(e.target.value as GroupMode);
                setChosen(null);
              }}
              className="min-w-[170px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              <option value="both">メンバー × Project</option>
              <option value="projectMember">Project × メンバー</option>
              <option value="member">メンバー別</option>
              <option value="project">Project別</option>
            </select>
          </label>
        </div>

        {/* サマリー KPI 5カラム */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs font-medium text-slate-500">目標Total MH</span>
            <strong className="mt-1 block text-2xl font-bold text-slate-900 font-mono-num">
              {nf.format(totals.target)}
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs font-medium text-slate-500">実績Total MH（月累計）</span>
            <strong className="mt-1 block text-2xl font-bold text-slate-900 font-mono-num">
              {nf.format(totals.actual)}
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs font-medium text-slate-500">
              週別MH合計（月累計と同値）
            </span>
            <strong className="mt-1 block text-2xl font-bold text-slate-900 font-mono-num">
              {nf.format(totals.actual)}
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs font-medium text-slate-500">残MH</span>
            <strong
              className={`mt-1 block text-2xl font-bold font-mono-num ${
                totals.remain < 0 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {nf.format(totals.remain)}
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs font-medium text-slate-500">消化率</span>
            <strong className="mt-1 block text-2xl font-bold text-slate-900 font-mono-num">
              {totals.target ? `${nf.format((100 * totals.actual) / totals.target)}%` : '—'}
            </strong>
          </div>
        </div>
        <p className="mt-2.5 text-xs text-slate-600">
          超過 <strong className="text-rose-600 font-mono-num">{totals.over}件</strong> / 注意{' '}
          <strong className="text-amber-600 font-mono-num">{totals.warn}件</strong>（しきい値 80%）。
          予測アラートではなく月間目標に対する現在の消化率です。
        </p>

        {/* Project クイックフィルター */}
        <div
          role="group"
          aria-label="Projectクイックフィルター"
          className="my-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3"
        >
          <button
            type="button"
            aria-pressed={!selectedProject}
            onClick={() => {
              setSelectedProject('');
              setChosen(null);
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              !selectedProject
                ? 'border-[#2459ac] bg-blue-50 text-[#1d488c] ring-1 ring-[#2459ac]'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            すべて
          </button>
          {visibleProjects.map((id) => {
            const active = selectedProject === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedProject(id);
                  setChosen(null);
                }}
                className={`rounded-lg border p-1 transition ${
                  active
                    ? 'border-[#2459ac] bg-blue-50 ring-1 ring-[#2459ac]'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <ProjectChip code={id} projectNames={projectNames} />
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[920px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/90 text-xs font-semibold text-slate-600">
                <th className="sticky top-0 bg-slate-100 px-3 py-2.5 text-left">
                  {groupMode === 'projectMember' ? 'Project（ID8）' : 'メンバー'}
                </th>
                <th className="sticky top-0 bg-slate-100 px-3 py-2.5 text-left">
                  {groupMode === 'projectMember' ? 'メンバー' : 'Project（ID8）'}
                </th>
                <th className="sticky top-0 bg-slate-100 px-3 py-2.5 text-right">目標Total MH</th>
                <th className="sticky top-0 bg-slate-100 px-3 py-2.5 text-right">
                  実績Total MH（月累計）
                </th>
                {periods.map((w, i) => (
                  <th
                    key={i}
                    title={`${iso(w.start)} ～ ${iso(w.end)}`}
                    className="sticky top-0 bg-slate-100 px-3 py-2.5 text-right"
                  >
                    {i + 1}W
                  </th>
                ))}
                <th className="sticky top-0 bg-slate-100 px-3 py-2.5 text-right">残MH</th>
                <th className="sticky top-0 bg-slate-100 px-3 py-2.5 text-right">消化率</th>
                <th className="sticky top-0 bg-slate-100 px-3 py-2.5 text-right">判定</th>
              </tr>
            </thead>
            <tbody>
              {summaryRows.length ? (
                summaryRows.map((r, i) => {
                  const rate = r.target ? (100 * r.actual) / r.target : null;
                  const status =
                    rate === null
                      ? 'none'
                      : rate > 100
                        ? 'exceeded'
                        : rate >= 80
                          ? 'warning'
                          : 'ok';
                  const isSelected =
                    chosen && chosen.member === r.member && chosen.project === r.project;
                  const colored = groupMode !== 'member';
                  const pStyle = colored ? projectColors(r.project) : null;
                  const remain = r.target - r.actual;

                  return (
                    <tr
                      key={`${r.member}-${r.project}-${i}`}
                      className={`border-b border-slate-200/80 transition ${
                        isSelected
                          ? 'bg-blue-50/90 ring-2 ring-inset ring-[#2459ac]'
                          : status === 'exceeded'
                            ? 'bg-rose-50/45 hover:bg-rose-50/75'
                            : status === 'warning'
                              ? 'bg-amber-50/45 hover:bg-amber-50/75'
                              : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3 py-2 text-left">
                        <button
                          type="button"
                          onClick={() =>
                            setChosen(
                              isSelected ? null : { member: r.member, project: r.project }
                            )
                          }
                          style={
                            (groupMode === 'projectMember' || groupMode === 'project') && pStyle
                              ? {
                                  backgroundColor: pStyle.chip,
                                  borderColor: pStyle.color,
                                }
                              : undefined
                          }
                          className={`rounded-md border px-2.5 py-1 text-xs font-bold transition ${
                            (groupMode === 'projectMember' || groupMode === 'project') && pStyle
                              ? 'text-slate-900 hover:brightness-95'
                              : 'border-slate-200 bg-slate-100 text-[#1c457e] hover:bg-blue-50'
                          }`}
                        >
                          {groupMode === 'projectMember'
                            ? projectDisplay(r.project)
                            : formatMemberLabel(r.member, memberMaster)}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-left">
                        {groupMode === 'projectMember' ? (
                          <span className="font-medium text-slate-800">
                            {formatMemberLabel(r.member, memberMaster)}
                          </span>
                        ) : groupMode === 'member' ? (
                          <span className="text-slate-600">{r.project}</span>
                        ) : (
                          <ProjectChip code={r.project} projectNames={projectNames} />
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                        {nf.format(r.target)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num font-semibold text-slate-900">
                        {nf.format(r.actual)}
                      </td>
                      {r.weeks.map((v, wi) => (
                        <td
                          key={wi}
                          className="px-3 py-2 text-right font-mono-num text-slate-600"
                        >
                          {nf.format(v)}
                        </td>
                      ))}
                      <td
                        className={`px-3 py-2 text-right font-mono-num font-semibold ${
                          remain < 0 ? 'text-rose-600' : 'text-slate-800'
                        }`}
                      >
                        {nf.format(remain)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                        {rate === null ? '—' : `${nf.format(rate)}%`}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${
                            status === 'exceeded'
                              ? 'bg-rose-100 text-rose-800'
                              : status === 'warning'
                                ? 'bg-amber-100 text-amber-800'
                                : status === 'none'
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {status === 'none'
                            ? '目標なし'
                            : status === 'exceeded'
                              ? '超過'
                              : status === 'warning'
                                ? '注意'
                                : '範囲内'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7 + periods.length} className="px-4 py-8 text-center text-slate-400">
                    該当データなし
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-slate-500">
          先頭列のボタンをクリックすると、選択した集計単位のActivity目標内訳・実績JOB内訳を下に絞り込み表示します。Project色はID8から固定生成し、超過：実績 &gt; 目標、注意：消化率80%以上（目標0の行は消化率を算出しません）。
        </p>
      </section>

      {/* ③ 目標Activity内訳 & ④ 実績JOB Code別内訳（縦配置・全幅表示） */}
      <div className="space-y-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">③ 目標Activity内訳</h2>
                {autoSyncPlanning ? (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <Link2 className="h-3 w-3" />
                    Planning双方向連携中
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {chosen
                  ? `${formatMemberLabel(chosen.member, memberMaster)} / ${chosen.project} の内訳`
                  : '表示条件に合う全件の内訳'}
                （ここで直接編集またはPlanning画面へ移動できます）
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                Status
                <select
                  aria-label="目標Activity Statusフィルター"
                  value={activityStatusFilter}
                  onChange={(e) => setActivityStatusFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="">すべて</option>
                  <option value="__active__">Close以外</option>
                  {ACTIVITY_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() =>
                  onAddPlanFromDashboard(
                    activeMonth,
                    chosen?.project || selectedProject || undefined,
                    chosen?.member || selectedMember || undefined
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg bg-[#2459ac] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d488c]"
              >
                <Plus className="h-3.5 w-3.5" />
                Planningに追加
              </button>
              <button
                type="button"
                onClick={() => setChosen(null)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                選択解除（全件）
              </button>
            </div>
          </div>

          <div className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[780px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-slate-600">
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                    メンバー
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                    Project
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                    Activity
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                    Status
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                    Start ～ 完了予定
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-right font-semibold">
                    目標MH
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-right font-semibold">
                    Planning連携
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredActivityDetail.length ? (
                  filteredActivityDetail.map((r, i) => {
                    const planId = r.sourcePlanId;
                    const statusVal = normalizeActivityStatus(r.status);
                    return (
                      <tr
                        key={planId ? `plan-${planId}-${i}` : `csv-${i}`}
                        className={`border-b border-slate-100 ${
                          statusVal === 'Close'
                            ? 'bg-slate-50/60 hover:bg-slate-100/70'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-2.5 py-2 text-slate-800 whitespace-nowrap">
                          {formatMemberLabel(r.member, memberMaster)}
                        </td>
                        <td className="px-2.5 py-2">
                          <ProjectChip code={r.project} projectNames={projectNames} />
                        </td>
                        <td className="px-2.5 py-2 text-slate-800">
                          <div>{r.activity}</div>
                          {r.unconverted ? (
                            <span
                              title={r.issueNote}
                              className="text-[10px] font-medium text-amber-700"
                            >
                              ※ 仮目標（見積MH基準 / {r.issueNote}）
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2.5 py-2">
                          {planId ? (
                            <select
                              aria-label={`${r.activity} Status`}
                              value={statusVal}
                              onChange={(e) =>
                                onQuickUpdatePlanActivity(planId, {
                                  status: normalizeActivityStatus(e.target.value),
                                })
                              }
                              className={`w-26 rounded border px-1.5 py-1 text-[11px] transition ${STATUS_SELECT_CLASS[statusVal]}`}
                            >
                              {ACTIVITY_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 font-mono-num text-slate-600 whitespace-nowrap">
                          {planId ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="date"
                                aria-label={`${r.activity} Start`}
                                value={r.start || ''}
                                onChange={(e) =>
                                  onQuickUpdatePlanActivity(planId, { start: e.target.value })
                                }
                                className="w-30 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-800"
                              />
                              <span className="text-[11px] text-slate-400">
                                → {r.finish || '—'}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">CSV目標</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono-num font-semibold text-slate-900">
                          {planId ? (
                            <div className="flex flex-col items-end gap-0.5">
                              <input
                                type="number"
                                aria-label={`${r.activity} 全体MH`}
                                min={0}
                                step={0.5}
                                value={r.estimateMh ?? r.mh}
                                onChange={(e) => {
                                  const n = Number(e.target.value);
                                  if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= 0) {
                                    onQuickUpdatePlanActivity(planId, { total: n });
                                  }
                                }}
                                title="全体MHを直接変更するとPlanningと日割りチャートも連動更新されます"
                                className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono-num text-xs font-semibold text-slate-900"
                              />
                              {r.estimateMh !== undefined && r.estimateMh !== r.mh ? (
                                <span className="text-[10px] font-normal text-slate-500">
                                  換算目標: {nf.format(r.mh)} MH
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            nf.format(r.mh)
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {planId ? (
                            <button
                              type="button"
                              onClick={() => onNavigateToPlanningActivity(planId)}
                              className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-[#1d488c] hover:bg-blue-100"
                            >
                              Planningで編集
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSendCsvTargetToPlanning(r)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Planningへ連携
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                      {activityDetail.length > 0
                        ? '選択したStatusに該当するActivityはありません'
                        : '目標Activityなし'}
                    </td>
                  </tr>
                )}
              </tbody>
              {filteredActivityDetail.length ? (
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900">
                    <td colSpan={5} className="px-2.5 py-2 text-left">
                      表示中Activity合計（{filteredActivityDetail.length}
                      {filteredActivityDetail.length !== activityDetail.length
                        ? ` / 全${activityDetail.length}`
                        : ''}
                      件）
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono-num">
                      {nf.format(filteredActivityDetail.reduce((sum, r) => sum + r.mh, 0))}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Activityと実績JOB Codeの自動紐づけは行いません。Status・Start・全体MHの編集はPlanning・日割りガントとリアルタイムで連動します。
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div>
            <h2 className="text-base font-bold text-slate-900">④ 実績JOB Code別内訳（参考）</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              実CSVのID9（Project Code）をJOB Code参考内訳として表示
            </p>
          </div>

          <div className="mt-3 max-h-[380px] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[560px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-slate-600">
                  <th className="sticky top-0 bg-slate-100 px-3 py-2 text-left font-semibold">
                    メンバー
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-3 py-2 text-left font-semibold">
                    Project（ID8）
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-3 py-2 text-left font-semibold">
                    JOB Code（ID9）
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-3 py-2 text-right font-semibold">
                    月累計MH
                  </th>
                  {periods.map((w, i) => (
                    <th
                      key={i}
                      title={`${iso(w.start)} ～ ${iso(w.end)}`}
                      className="sticky top-0 bg-slate-100 px-2.5 py-2 text-right font-semibold"
                    >
                      {i + 1}W
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {jobDetail.length ? (
                  jobDetail.map((r, i) => (
                    <tr key={i} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2 text-slate-800 whitespace-nowrap">
                        {formatMemberLabel(r.member, memberMaster)}
                      </td>
                      <td className="px-3 py-2">
                        <ProjectChip code={r.project} projectNames={projectNames} />
                      </td>
                      <td className="px-3 py-2 font-mono-num text-slate-700">{r.job}</td>
                      <td className="px-3 py-2 text-right font-mono-num font-semibold text-slate-900">
                        {nf.format(r.actual)}
                      </td>
                      {r.weeks.map((v, wi) => (
                        <td
                          key={wi}
                          className="px-2.5 py-2 text-right font-mono-num text-slate-600"
                        >
                          {nf.format(v)}
                        </td>
                      ))}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4 + periods.length} className="px-3 py-6 text-center text-slate-400">
                      実績JOB Codeなし
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">予実突合のキーには使用しません。</p>
        </section>
      </div>

      {/* ⑤ Weekly MH Report（月曜報告用） */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ⑤ Weekly MH Report（月曜報告用）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              土曜～金曜の7日間を集計。月をまたぐ週は月別MHも併記します。
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportWeekly}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2459ac] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d488c]"
          >
            <Download className="h-3.5 w-3.5" />
            週次レポートをCSV出力
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            報告対象週（土曜～金曜）
            <select
              value={activeWeeklyPeriod}
              onChange={(e) => setWeeklyPeriod(e.target.value)}
              className="min-w-[270px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              {weekStarts.map((start) => {
                const sIso = iso(start);
                const end = addDays(start, 6);
                const monday = addDays(start, 9);
                return (
                  <option key={sIso} value={sIso}>
                    {`${sIso} ～ ${iso(end)}（${iso(monday)} 報告）`}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            集計表示
            <select
              value={weeklyGroup}
              onChange={(e) => setWeeklyGroup(e.target.value as WeeklyGroupMode)}
              className="min-w-[180px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              <option value="projectMember">Project × メンバー</option>
              <option value="project">Project別</option>
              <option value="member">メンバー別</option>
            </select>
          </label>

          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <span className="block text-xs text-slate-500">対象期間</span>
              <strong className="mt-0.5 block text-sm font-bold text-slate-900 font-mono-num">
                {weeklyData.start && weeklyData.end
                  ? `${iso(weeklyData.start)} ～ ${iso(weeklyData.end)}`
                  : 'データなし'}
              </strong>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <span className="block text-xs text-slate-500">週間実績 Total MH</span>
              <strong className="mt-0.5 block text-lg font-bold text-slate-900 font-mono-num">
                {nf.format(weeklyData.sum.total)}
              </strong>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <span className="block text-xs text-slate-500">報告日（月曜日）</span>
              <strong className="mt-0.5 block text-sm font-bold text-slate-900 font-mono-num">
                {weeklyData.monday ? iso(weeklyData.monday) : '—'}
              </strong>
            </div>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[650px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600">
                <th className="px-3 py-2.5 text-left">
                  {weeklyGroup === 'member' ? 'メンバー' : 'Project（ID8）'}
                </th>
                <th className="px-3 py-2.5 text-left">
                  {weeklyGroup === 'project' ? '集計' : 'メンバー'}
                </th>
                <th className="px-3 py-2.5 text-right">{`${weeklyData.month1} MH`}</th>
                <th className="px-3 py-2.5 text-right">
                  {weeklyData.different ? `${weeklyData.month2} MH` : 'その他の月MH'}
                </th>
                <th className="px-3 py-2.5 text-right">週間実績MH</th>
              </tr>
            </thead>
            <tbody>
              {weeklyData.rows.length ? (
                weeklyData.rows.map((r, i) => (
                  <tr key={i} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 text-left">
                      {weeklyGroup === 'member' ? (
                        <span className="font-medium text-slate-800">
                          {formatMemberLabel(r.project, memberMaster)}
                        </span>
                      ) : (
                        <ProjectChip code={r.project} projectNames={projectNames} />
                      )}
                    </td>
                    <td className="px-3 py-2 text-left text-slate-700">
                      {weeklyGroup === 'project' || weeklyGroup === 'member'
                        ? '—'
                        : formatMemberLabel(r.member, memberMaster)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num text-slate-700">
                      {nf.format(r.first)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num text-slate-700">
                      {nf.format(r.second)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num font-bold text-slate-900">
                      {nf.format(r.total)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    この週に該当する実績はありません
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 text-sm font-bold text-slate-900">
                <th colSpan={2} className="px-3 py-2.5 text-left">
                  合計
                </th>
                <th className="px-3 py-2.5 text-right font-mono-num">
                  {nf.format(weeklyData.sum.first)}
                </th>
                <th className="px-3 py-2.5 text-right font-mono-num">
                  {nf.format(weeklyData.sum.second)}
                </th>
                <th className="px-3 py-2.5 text-right font-mono-num">
                  {nf.format(weeklyData.sum.total)}
                </th>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          上部のSection・メンバー・Projectフィルターと連動します（対象月フィルターは適用せず、週全体を集計します）。
        </p>
      </section>

      {/* ⑥ Project名称・契約形態マスター（ID8 ↔ 通称） */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ⑥ Project名称・契約形態マスター（ID8 ↔ 通称）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              ID8をキーとしてProject通称・契約形態（RB / LS）を設定します。共有メンバーへ反映するには public_data.js をダウンロードして上書きしてください。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openModal({
                  kind: 'prompt',
                  title: 'Project追加',
                  message: '登録する ID8（Project Code）を入力してください。',
                  placeholder: '例: ATS52',
                  confirmLabel: '追加',
                  onConfirm: (code) => {
                    onAddProjectMaster(code);
                    setProjectMapMsg(`${code} をProjectマスターに追加しました。`);
                  },
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              ＋Project追加
            </button>
            <button
              type="button"
              onClick={() => {
                onPublishPublicData('Projectマスターから出力');
                setProjectMapMsg(
                  'public_data.jsをダウンロードしました。共有フォルダの同名ファイルを上書きしてください。'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2459ac] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d488c]"
            >
              <Download className="h-3.5 w-3.5" />
              通称をpublic_data.jsに保存（ダウンロード）
            </button>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[600px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100 text-slate-600">
                <th className="px-3 py-2 text-left font-semibold">ID8（Project Code）</th>
                <th className="px-3 py-2 text-left font-semibold">Project通称（編集可）</th>
                <th className="px-3 py-2 text-left font-semibold">契約形態</th>
                <th className="px-3 py-2 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody>
              {masterCodes.length ? (
                masterCodes.map((code) => (
                  <tr key={code} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2">
                      <ProjectChip code={code} projectNames={projectNames} />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        maxLength={120}
                        value={projectNames[code] || ''}
                        onChange={(e) => {
                          onUpdateProjectName(code, e.target.value);
                          setProjectMapMsg(
                            `${code} の通称を更新しました。共有反映にはpublic_data.jsを出力してください。`
                          );
                        }}
                        placeholder="通称を入力"
                        className="w-full min-w-[220px] max-w-md rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2459ac] focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={projectContracts[code] || ''}
                        onChange={(e) =>
                          onUpdateProjectContract(code, e.target.value as ContractType)
                        }
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      >
                        <option value="">未設定</option>
                        <option value="RB">RB</option>
                        <option value="LS">LS</option>
                      </select>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onClearProjectName(code)}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          通称クリア
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openModal({
                              kind: 'confirm',
                              title: 'Projectマスター削除',
                              message: `${code} をProjectマスターの一覧から削除しますか？\nMH・実績・Planningの元データは削除しません。`,
                              confirmLabel: '削除',
                              danger: true,
                              onConfirm: () => onDeleteProjectMaster(code),
                            })
                          }
                          className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                    Projectなし
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {projectMapMsg ? (
          <p aria-live="polite" className="mt-2 text-xs font-medium text-emerald-700">
            {projectMapMsg}
          </p>
        ) : null}
      </section>

      {/* 集計ルール（折りたたみ） */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setRulesOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-bold text-slate-800 hover:bg-slate-50"
        >
          <span>集計ルール・仕様メモ</span>
          {rulesOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-500" />
          )}
        </button>
        {rulesOpen ? (
          <div className="border-t border-slate-200 px-4 py-3 text-xs leading-relaxed text-slate-600">
            実績CSVは各行が増分MH。実績CSVの対象週を、月境界を区切った土曜～金曜の週単位で置換し、他期間は保持します。目標CSVはCSV内の対象月単位で置換します。月累計は対象月の全明細を合算。週区分は土曜日～金曜日です。月初と月末では週を月境界で分割し、各月に属する日付だけを集計します。月によって4～6週となり、月累計は各週の合計です。実CSVのID8（Group Code）をProjectとし、ID29（Assigned Section）でSectionを絞ります。初期Sectionは0E25。目標CSVのProject欄にはID8と一致する値を入力してください。目標CSVにはSection列がないため、実績CSVから確認できるSection所属者だけを対象にします。実績がないメンバーも対象にするには、別途メンバーマスターが必要です。氏名の表記は両CSVで一致させてください。
          </div>
        ) : null}
      </section>
    </div>
  );
}
