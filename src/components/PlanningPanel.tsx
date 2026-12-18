import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Link2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ActivityStatus,
  ActualRow,
  ContractType,
  CostData,
  GroupMode,
  MemberMasterEntry,
  PlanActivity,
  TargetRow,
} from '../types';
import {
  ACTIVITY_STATUSES,
  addDays,
  computeDailyPlan,
  csvParse,
  dailyKey,
  dailySectionMap,
  dateVal,
  decodeFile,
  downloadCsv,
  effectiveActivityMonth,
  formatMemberLabel,
  iso,
  moneyFmt,
  monthVal,
  nf,
  norm,
  normalizeActivityStatus,
  parseNumber,
  projectColors,
  rateFor,
  resolveMemberKey,
  resolveMemberSection,
  scheduleFinish,
  sortCloseToBottom,
  targetFor,
  targetIssue,
  workday,
} from '../utils/mhLogic';
import type { ModalConfig } from './ConfirmModal';
import { ProjectChip } from './ProjectChip';

interface PlanningPanelProps {
  targets: TargetRow[];
  actuals: ActualRow[];
  planActivities: PlanActivity[];
  planMembers: string[];
  memberMaster: Record<string, MemberMasterEntry>;
  planMonth: string;
  setPlanMonth: (m: string) => void;
  planCapacity: number;
  setPlanCapacity: (c: number) => void;
  autoSyncPlanning: boolean;
  setAutoSyncPlanning: (v: boolean) => void;
  fallbackEstimateMh: boolean;
  focusedPlanId: number | null;
  clearFocusedPlanId: () => void;
  onGoDashboard: () => void;
  projectNames: Record<string, string>;
  projectContracts: Record<string, ContractType>;
  costData: CostData | null;
  dailyOverrides: Record<string, number>;
  onUploadMemberListCsv: (file: File) => Promise<void>;
  onUpdateActivities: (next: PlanActivity[], reason?: string) => void;
  onAddActivity: (month: string) => void;
  onAddMember: (name: string, manNo?: string, section?: string) => void;
  onApplyToDashboard: (month: string, rows: TargetRow[], label: string) => void;
  onPublishPublicData: (sourceLabel?: string) => void;
  onUpdateDailyOverride: (key: string, val: number) => void;
  onClearDailyMonthOverrides: (month: string) => void;
  openModal: (cfg: ModalConfig) => void;
}

type CellDensity = 'compact' | 'standard' | 'wide';
type PlanGroupMode = 'default' | GroupMode;
type PlanSortBy = 'default' | 'startAsc' | 'mhDesc' | 'mhAsc' | 'status';

const STATUS_ORDER: Record<ActivityStatus, number> = {
  Open: 0,
  Ongoing: 1,
  HOLD: 2,
  Close: 3,
};

const STATUS_SELECT_CLASS: Record<ActivityStatus, string> = {
  Open: 'border-sky-300 bg-sky-50 text-sky-800 font-semibold',
  Ongoing: 'border-emerald-300 bg-emerald-50 text-emerald-800 font-semibold',
  HOLD: 'border-amber-300 bg-amber-50 text-amber-800 font-semibold',
  Close: 'border-slate-300 bg-slate-100 text-slate-600 font-semibold',
};

const STATUS_TAG_CLASS: Record<ActivityStatus, string> = {
  Open: 'border border-sky-200 bg-sky-50 text-sky-800',
  Ongoing: 'border border-emerald-200 bg-emerald-50 text-emerald-800',
  HOLD: 'border border-amber-200 bg-amber-50 text-amber-800',
  Close: 'border border-slate-200 bg-slate-100 text-slate-600',
};

export function PlanningPanel({
  targets,
  actuals,
  planActivities,
  planMembers,
  memberMaster,
  planMonth,
  setPlanMonth,
  planCapacity,
  setPlanCapacity,
  autoSyncPlanning,
  setAutoSyncPlanning,
  fallbackEstimateMh,
  focusedPlanId,
  clearFocusedPlanId,
  onGoDashboard,
  projectNames,
  projectContracts,
  costData,
  dailyOverrides,
  onUploadMemberListCsv,
  onUpdateActivities,
  onAddActivity,
  onAddMember,
  onApplyToDashboard,
  onPublishPublicData,
  onUpdateDailyOverride,
  onClearDailyMonthOverrides,
  openModal,
}: PlanningPanelProps) {
  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const [showLoadSidebar, setShowLoadSidebar] = useState(true);
  const [sectionFilter, setSectionFilter] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [planGroupMode, setPlanGroupMode] = useState<PlanGroupMode>('default');
  const [planSortBy, setPlanSortBy] = useState<PlanSortBy>('default');
  const [chosenGroup, setChosenGroup] = useState<{ member?: string; project?: string } | null>(null);
  const [showGantt, setShowGantt] = useState(true);
  const [ganttScope, setGanttScope] = useState<'month' | 'all'>('all');
  const [ganttSection, setGanttSection] = useState('');
  const [ganttMember, setGanttMember] = useState('');
  const [ganttProject, setGanttProject] = useState('');
  const [ganttFrom, setGanttFrom] = useState('');
  const [ganttTo, setGanttTo] = useState('');
  const [dragPlan, setDragPlan] = useState(false);
  const [dragMemberCsv, setDragMemberCsv] = useState(false);
  const [newMemberManNo, setNewMemberManNo] = useState('');
  const [newMemberInput, setNewMemberInput] = useState('');
  const [planStatus, setPlanStatus] = useState<{ text: string; bad: boolean }>({
    text: '',
    bad: false,
  });

  // Daily grid states
  const [dailyMonth, setDailyMonth] = useState(() =>
    /^\d{4}-\d{2}$/.test(planMonth) && Number(planMonth.slice(0, 4)) >= 2000 && Number(planMonth.slice(0, 4)) <= 2100
      ? planMonth
      : '2026-12'
  );
  const [dailySection, setDailySection] = useState('');
  const [dailyMember, setDailyMember] = useState('');
  const [dailyLimit, setDailyLimit] = useState(7);
  const [cellDensity, setCellDensity] = useState<CellDensity>('compact');
  const [isWorkspaceExpanded, setIsWorkspaceExpanded] = useState(false);

  const planFileRef = useRef<HTMLInputElement>(null);
  const memberFileRef = useRef<HTMLInputElement>(null);

  const costMaster = costData && Array.isArray(costData.rates) ? costData.rates : null;

  // Scroll & focus highlight when jumped from Dashboard
  useEffect(() => {
    if (!focusedPlanId) return;
    const rowEl = document.querySelector(`tr[data-plan-id="${focusedPlanId}"]`);
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(() => clearFocusedPlanId(), 4000);
    return () => window.clearTimeout(timer);
  }, [focusedPlanId, clearFocusedPlanId]);

  // Sync dailyMonth automatically when a dated start month exists if dailyMonth has no dated activities
  useEffect(() => {
    const datedMonths = planActivities
      .map((a) => (a.start && dateVal(a.start) ? a.start.slice(0, 7) : ''))
      .filter(Boolean);
    if (datedMonths.length && !datedMonths.includes(dailyMonth)) {
      setDailyMonth(datedMonths[0]);
    }
  }, [planActivities, dailyMonth]);

  // Distinct effective months present in planActivities (e.g., normalizes "4635-07" -> "2026-12")
  const existingPlanMonths = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of planActivities) {
      const m = effectiveActivityMonth(a);
      if (!m) continue;
      counts.set(m, (counts.get(m) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [planActivities]);

  const people = useMemo(
    () =>
      [
        ...new Set(
          [
            ...Object.keys(memberMaster),
            ...targets.map((r) => r.member),
            ...actuals.map((r) => r.member),
            ...planMembers,
            ...planActivities.flatMap((a) => a.allocations.map((x) => x.member)),
          ].filter(Boolean)
        ),
      ].sort((a, b) =>
        formatMemberLabel(a, memberMaster).localeCompare(formatMemberLabel(b, memberMaster), 'ja')
      ),
    [memberMaster, targets, actuals, planMembers, planActivities]
  );

  const activeActivities = useMemo(
    () =>
      planMonth === '__ALL__'
        ? planActivities
        : planActivities.filter((a) => effectiveActivityMonth(a) === planMonth),
    [planActivities, planMonth]
  );

  const filterSectionOptions = useMemo(() => {
    const set = new Set<string>(
      [
        ...Object.values(memberMaster).map((m) => String(m.section || '').trim()),
        ...actuals.map((r) => String(r.section || '').trim()),
        ...activeActivities.map((a) => String(a.section || '').trim()),
      ].filter(Boolean)
    );
    const arr = [...set].sort((a, b) => a.localeCompare(b, 'ja'));
    const hasUnset = activeActivities.some((a) => {
      const pic = a.allocations[0]?.member || '';
      return resolveMemberSection(pic, memberMaster, actuals, a.section) === '__unset__';
    });
    if (hasUnset && !arr.includes('__unset__')) arr.push('__unset__');
    return arr;
  }, [memberMaster, actuals, activeActivities]);

  const filterMemberOptions = useMemo(
    () =>
      [
        ...new Set(
          activeActivities.flatMap((a) => a.allocations.map((x) => x.member)).filter(Boolean)
        ),
      ].sort((a, b) =>
        formatMemberLabel(a, memberMaster).localeCompare(formatMemberLabel(b, memberMaster), 'ja')
      ),
    [activeActivities, memberMaster]
  );

  const filterProjectOptions = useMemo(
    () =>
      [...new Set(activeActivities.map((a) => String(a.project || '').trim()).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, 'ja')
      ),
    [activeActivities]
  );

  const comparePlanActivities = useMemo(() => {
    const bySort = (a: PlanActivity, b: PlanActivity): number => {
      if (planSortBy === 'startAsc') {
        const sa = a.start || '9999-12-31';
        const sb = b.start || '9999-12-31';
        return sa.localeCompare(sb);
      }
      if (planSortBy === 'mhDesc') return (b.total || 0) - (a.total || 0);
      if (planSortBy === 'mhAsc') return (a.total || 0) - (b.total || 0);
      if (planSortBy === 'status') {
        return (
          STATUS_ORDER[normalizeActivityStatus(a.status)] -
          STATUS_ORDER[normalizeActivityStatus(b.status)]
        );
      }
      return 0;
    };

    const memberLabel = (a: PlanActivity) => {
      const m = a.allocations[0]?.member || '';
      return m ? formatMemberLabel(m, memberMaster) : '\uffff未選択';
    };
    const projectLabel = (a: PlanActivity) => String(a.project || '').trim() || '\uffff未設定';

    return (a: PlanActivity, b: PlanActivity): number => {
      if (planGroupMode === 'both') {
        return (
          memberLabel(a).localeCompare(memberLabel(b), 'ja') ||
          projectLabel(a).localeCompare(projectLabel(b), 'ja') ||
          bySort(a, b) ||
          a.activity.localeCompare(b.activity, 'ja')
        );
      }
      if (planGroupMode === 'projectMember') {
        return (
          projectLabel(a).localeCompare(projectLabel(b), 'ja') ||
          memberLabel(a).localeCompare(memberLabel(b), 'ja') ||
          bySort(a, b) ||
          a.activity.localeCompare(b.activity, 'ja')
        );
      }
      if (planGroupMode === 'member') {
        return (
          memberLabel(a).localeCompare(memberLabel(b), 'ja') ||
          bySort(a, b) ||
          projectLabel(a).localeCompare(projectLabel(b), 'ja') ||
          a.activity.localeCompare(b.activity, 'ja')
        );
      }
      if (planGroupMode === 'project') {
        return (
          projectLabel(a).localeCompare(projectLabel(b), 'ja') ||
          bySort(a, b) ||
          memberLabel(a).localeCompare(memberLabel(b), 'ja') ||
          a.activity.localeCompare(b.activity, 'ja')
        );
      }
      return bySort(a, b);
    };
  }, [planGroupMode, planSortBy, memberMaster]);

  const baseFilteredActivities = useMemo(() => {
    return activeActivities.filter((a) => {
      const pic = a.allocations[0]?.member || '';
      if (sectionFilter) {
        const sec = resolveMemberSection(pic, memberMaster, actuals, a.section);
        if (sec !== sectionFilter) return false;
      }
      if (memberFilter) {
        if (memberFilter === '__unset__') {
          if (pic) return false;
        } else if (pic !== memberFilter) {
          return false;
        }
      }
      if (projectFilter) {
        if (String(a.project || '').trim() !== projectFilter) return false;
      }
      if (statusFilter) {
        const st = normalizeActivityStatus(a.status);
        if (statusFilter === '__active__') {
          if (st === 'Close') return false;
        } else if (st !== statusFilter) {
          return false;
        }
      }
      return true;
    });
  }, [activeActivities, sectionFilter, memberFilter, projectFilter, statusFilter, memberMaster, actuals]);

  const groupedSummaryRows = useMemo(() => {
    if (planGroupMode === 'default') return [];
    const map = new Map<
      string,
      {
        member: string;
        project: string;
        count: number;
        estimateMh: number;
        targetMh: number;
        targetValid: boolean;
        cost: number;
        projects: Set<string>;
        members: Set<string>;
      }
    >();

    for (const a of baseFilteredActivities) {
      const x = a.allocations[0] || { member: '', mh: a.total };
      const mKey = x.member || '';
      const pKey = String(a.project || '').trim();
      const key =
        planGroupMode === 'member'
          ? JSON.stringify([mKey, ''])
          : planGroupMode === 'project'
            ? JSON.stringify(['', pKey])
            : JSON.stringify([mKey, pKey]);

      if (!map.has(key)) {
        map.set(key, {
          member: planGroupMode === 'project' ? '__ALL__' : mKey,
          project: planGroupMode === 'member' ? '__ALL__' : pKey,
          count: 0,
          estimateMh: 0,
          targetMh: 0,
          targetValid: true,
          cost: 0,
          projects: new Set(),
          members: new Set(),
        });
      }
      const entry = map.get(key)!;
      entry.count += 1;
      entry.estimateMh += Number(a.total) || 0;
      if (pKey) entry.projects.add(pKey);
      if (mKey) entry.members.add(mKey);

      const tgt = targetFor(a, x, projectContracts, costData, memberMaster);
      if (tgt !== null) {
        entry.targetMh += tgt;
      } else if (fallbackEstimateMh && x.member) {
        entry.targetMh += Number(a.total) || 0;
      } else {
        entry.targetValid = false;
      }

      if (costMaster && x.member) {
        const rate = rateFor(x.member, costData, memberMaster);
        if (rate !== null) entry.cost += (Number(a.total) || 0) * rate;
      }
    }

    const labelFor = (m: string) => (m ? formatMemberLabel(m, memberMaster) : '\uffff未選択');
    const projFor = (p: string) => p || '\uffff未設定';

    return [...map.values()].sort((a, b) => {
      if (planGroupMode === 'projectMember' || planGroupMode === 'project') {
        return (
          projFor(a.project).localeCompare(projFor(b.project), 'ja') ||
          labelFor(a.member).localeCompare(labelFor(b.member), 'ja')
        );
      }
      return (
        labelFor(a.member).localeCompare(labelFor(b.member), 'ja') ||
        projFor(a.project).localeCompare(projFor(b.project), 'ja')
      );
    });
  }, [baseFilteredActivities, planGroupMode, projectContracts, costData, memberMaster, fallbackEstimateMh, costMaster]);

  const displayedActivities = useMemo(() => {
    const filtered = !chosenGroup
      ? baseFilteredActivities
      : baseFilteredActivities.filter((a) => {
          const pic = a.allocations[0]?.member || '';
          const proj = String(a.project || '').trim();
          if (chosenGroup.member !== undefined && pic !== chosenGroup.member) return false;
          if (chosenGroup.project !== undefined && proj !== chosenGroup.project) return false;
          return true;
        });

    const sorted =
      planGroupMode !== 'default' || planSortBy !== 'default'
        ? [...filtered].sort(comparePlanActivities)
        : filtered;

    return sortCloseToBottom(sorted);
  }, [baseFilteredActivities, chosenGroup, planGroupMode, planSortBy, comparePlanActivities]);

  // Ensure focused activity isn't hidden behind filters
  useEffect(() => {
    if (!focusedPlanId) return;
    if (
      activeActivities.some((a) => a.id === focusedPlanId) &&
      !displayedActivities.some((a) => a.id === focusedPlanId)
    ) {
      setSectionFilter('');
      setMemberFilter('');
      setProjectFilter('');
      setStatusFilter('');
      setChosenGroup(null);
    }
  }, [focusedPlanId, activeActivities, displayedActivities]);

  const planSummary = useMemo(() => {
    const load = new Map<string, number>();
    let planned = 0;
    let assigned = 0;
    let overCount = 0;

    for (const a of activeActivities) {
      planned += a.total;
      const used = a.allocations.reduce((v, x) => v + x.mh, 0);
      assigned += used;
      if (a.total - used < -0.00001) overCount++;

      for (const x of a.allocations) {
        if (x.member && x.mh > 0) {
          const t = targetFor(a, x, projectContracts, costData, memberMaster);
          const effectiveMh = t !== null ? t : fallbackEstimateMh ? Number(x.mh) || 0 : null;
          if (effectiveMh !== null) {
            load.set(x.member, (load.get(x.member) || 0) + effectiveMh);
          }
        }
      }
    }

    const loadEntries = [...load.entries()].sort((a, b) => b[1] - a[1]);

    let costSum = 0;
    const costMissing = new Set<string>();
    if (costMaster) {
      for (const a of activeActivities) {
        for (const x of a.allocations) {
          if (x.member && x.mh > 0) {
            const rate = rateFor(x.member, costData, memberMaster);
            if (rate === null) costMissing.add(x.member);
            else costSum += x.mh * rate;
          }
        }
      }
    }

    return { planned, assigned, overCount, loadEntries, costSum, costMissing };
  }, [activeActivities, projectContracts, costData, memberMaster, costMaster, fallbackEstimateMh]);

  // Section list shared across Gantt & Daily grid
  const dailySectionsList = useMemo(() => {
    const set = new Set<string>(
      [
        ...Object.values(memberMaster).map((m) => String(m.section || '').trim()),
        ...actuals.map((r) => String(r.section || '').trim()),
        ...planActivities.map((a) => String(a.section || '').trim()),
      ].filter(Boolean)
    );
    const arr = [...set].sort((a, b) => a.localeCompare(b, 'ja'));
    const hasUnset = planActivities.some((a) => {
      const pic = a.allocations[0]?.member || '';
      return resolveMemberSection(pic, memberMaster, actuals, a.section) === '__unset__';
    });
    if (hasUnset && !arr.includes('__unset__')) {
      arr.push('__unset__');
    }
    return arr;
  }, [memberMaster, planActivities, actuals]);

  const effectiveGanttSection = dailySectionsList.includes(ganttSection) ? ganttSection : '';

  // Gantt calculations
  const ganttScopedBase = useMemo(() => {
    const base =
      ganttScope === 'all' || planMonth === '__ALL__' ? planActivities : activeActivities;
    return base.filter((a) => {
      if (!a.start || !dateVal(a.start) || a.total < 0) return false;
      if (effectiveGanttSection) {
        const pic = a.allocations[0]?.member || '';
        const sec = resolveMemberSection(pic, memberMaster, actuals, a.section);
        if (sec !== effectiveGanttSection) return false;
      }
      return true;
    });
  }, [
    ganttScope,
    planMonth,
    planActivities,
    activeActivities,
    effectiveGanttSection,
    memberMaster,
    actuals,
  ]);

  const ganttMemberOptions = useMemo(
    () =>
      [...new Set(ganttScopedBase.map((a) => a.allocations[0]?.member || '').filter(Boolean))].sort(
        (a, b) =>
          formatMemberLabel(a, memberMaster).localeCompare(formatMemberLabel(b, memberMaster), 'ja')
      ),
    [ganttScopedBase, memberMaster]
  );

  const ganttHasUnsetMember = useMemo(
    () => ganttScopedBase.some((a) => !(a.allocations[0]?.member || '')),
    [ganttScopedBase]
  );

  const ganttProjectOptions = useMemo(
    () =>
      [...new Set(ganttScopedBase.map((a) => String(a.project || '').trim()).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, 'ja')
      ),
    [ganttScopedBase]
  );

  const effectiveGanttMember =
    ganttMember === '__unset__'
      ? ganttHasUnsetMember
        ? '__unset__'
        : ''
      : ganttMemberOptions.includes(ganttMember)
        ? ganttMember
        : '';

  const effectiveGanttProject = ganttProjectOptions.includes(ganttProject) ? ganttProject : '';

  const ganttSourceActivities = useMemo(() => {
    const filtered = ganttScopedBase.filter((a) => {
      const pic = a.allocations[0]?.member || '';
      if (effectiveGanttMember) {
        if (effectiveGanttMember === '__unset__') {
          if (pic) return false;
        } else if (pic !== effectiveGanttMember) {
          return false;
        }
      }
      if (effectiveGanttProject && String(a.project || '').trim() !== effectiveGanttProject) {
        return false;
      }
      if (statusFilter) {
        const st = normalizeActivityStatus(a.status);
        if (statusFilter === '__active__' && st === 'Close') return false;
        if (statusFilter !== '__active__' && st !== statusFilter) return false;
      }
      return true;
    });
    const sorted =
      planGroupMode !== 'default' || planSortBy !== 'default'
        ? [...filtered].sort(comparePlanActivities)
        : filtered;
    return sortCloseToBottom(sorted);
  }, [
    ganttScopedBase,
    effectiveGanttMember,
    effectiveGanttProject,
    statusFilter,
    planGroupMode,
    planSortBy,
    comparePlanActivities,
  ]);

  const ganttItems = useMemo(
    () =>
      ganttSourceActivities.map((a) => ({
        a,
        finish: scheduleFinish(a.start, a.total),
      })),
    [ganttSourceActivities]
  );

  const validGanttItems = useMemo(() => ganttItems.filter((x) => x.finish), [ganttItems]);

  const effectiveGanttRange = useMemo(() => {
    const autoFrom = validGanttItems.length
      ? validGanttItems.map((x) => x.a.start).sort()[0]
      : '';
    const autoTo = validGanttItems.length
      ? validGanttItems.map((x) => x.finish).sort().at(-1) || ''
      : '';
    const from = ganttFrom || autoFrom;
    const to = ganttTo || autoTo;
    const fromD = dateVal(from);
    const toD = dateVal(to);
    if (!fromD || !toD || toD < fromD) {
      return { from, to, fromD: null, toD: null, days: 0, dayCols: [] as Date[] };
    }
    const days = Math.round((toD.getTime() - fromD.getTime()) / 86400000) + 1;
    const dayCols: Date[] = [];
    if (days <= 730) {
      for (let i = 0; i < days; i++) {
        dayCols.push(addDays(fromD, i));
      }
    }
    return { from, to, fromD, toD, days, dayCols };
  }, [validGanttItems, ganttFrom, ganttTo]);

  const effectiveDailySection = dailySectionsList.includes(dailySection) ? dailySection : '';

  const dailyGrid = useMemo(
    () =>
      computeDailyPlan({
        month: dailyMonth,
        selectedSection: effectiveDailySection,
        planActivities,
        actuals,
        people,
        projectContracts,
        costData,
        memberMaster,
        fallbackToEstimate: fallbackEstimateMh,
      }),
    [
      dailyMonth,
      effectiveDailySection,
      planActivities,
      actuals,
      people,
      projectContracts,
      costData,
      memberMaster,
      fallbackEstimateMh,
    ]
  );

  const allDailyNames = useMemo(
    () =>
      [...dailyGrid.result.keys()]
        .filter(Boolean)
        .sort((a, b) =>
          formatMemberLabel(a, memberMaster).localeCompare(formatMemberLabel(b, memberMaster), 'ja')
        ),
    [dailyGrid.result, memberMaster]
  );

  const effectiveDailyMember = allDailyNames.includes(dailyMember) ? dailyMember : '';

  const dailyNames = useMemo(
    () => (effectiveDailyMember ? [effectiveDailyMember] : allDailyNames),
    [allDailyNames, effectiveDailyMember]
  );

  const dailyTotalsByDate = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const d of dailyGrid.dates) totals[d] = 0;
    for (const name of dailyNames) {
      const row = dailyGrid.result.get(name) || {};
      for (const d of dailyGrid.dates) {
        const key = dailyKey(dailyGrid.month, effectiveDailySection, name, d);
        const rawVal = Object.hasOwn(dailyOverrides, key)
          ? Number(dailyOverrides[key])
          : row[d] || 0;
        const n = Number.isFinite(rawVal) ? rawVal : 0;
        totals[d] += n;
      }
    }
    return totals;
  }, [dailyGrid, dailyNames, effectiveDailySection, dailyOverrides]);

  const dailyGrandTotal = useMemo(
    () => Object.values(dailyTotalsByDate).reduce((a, b) => a + b, 0),
    [dailyTotalsByDate]
  );

  // Handlers
  const handleActivityChange = (
    id: number,
    field: 'project' | 'activity' | 'status' | 'total' | 'start' | 'section' | 'member',
    rawValue: string
  ) => {
    const next = planActivities.map((a) => {
      if (a.id !== id) return a;
      const curAlloc = a.allocations[0] || { member: '', mh: a.total };
      if (field === 'member') {
        return { ...a, allocations: [{ member: rawValue, mh: a.total }] };
      }
      if (field === 'status') {
        return { ...a, status: normalizeActivityStatus(rawValue) };
      }
      if (field === 'total') {
        const n = Number(rawValue);
        if (rawValue.trim() === '' || !Number.isFinite(n) || n < 0) {
          setPlanStatus({ text: 'MHは0以上の数値で入力してください', bad: true });
          return a;
        }
        return { ...a, total: n, allocations: [{ member: curAlloc.member, mh: n }] };
      }
      return { ...a, [field]: rawValue };
    });
    if (field === 'start' || field === 'total') {
      setGanttFrom('');
      setGanttTo('');
    }
    setPlanStatus({ text: '', bad: false });
    onUpdateActivities(next, 'Planning編集');
  };

  const handleImportTarget = () => {
    if (!targets.length) {
      setPlanStatus({
        text: '目標データがありません。先に目標CSVを読み込んでください。',
        bad: true,
      });
      return;
    }
    const run = () => {
      let nextId = Math.max(1, ...planActivities.map((a) => a.id + 1));
      const map = new Map<string, PlanActivity>();
      for (const r of targets) {
        const key = JSON.stringify([r.month, r.project, r.activity]);
        if (!map.has(key)) {
          map.set(key, {
            id: nextId++,
            month: r.month,
            project: r.project,
            activity: r.activity,
            status: 'Open',
            total: 0,
            start: '',
            section: '',
            allocations: [],
          });
        }
        const a = map.get(key)!;
        a.total += r.mh;
        a.allocations.push({ member: r.member, mh: r.mh });
      }
      const imported = [...map.values()];
      onUpdateActivities(imported, 'Planningへ既存目標を取り込み');
      if (imported[0]?.month) setPlanMonth(imported[0].month);
      setPlanStatus({
        text: `目標CSVから${imported.length}件のActivityを取り込みました`,
        bad: false,
      });
    };

    if (planActivities.length) {
      openModal({
        kind: 'confirm',
        title: '既存計画の上書き確認',
        message: 'Planningの既存計画を目標データから作り直しますか？',
        confirmLabel: '作り直す',
        onConfirm: run,
      });
    } else {
      run();
    }
  };

  const handleImportPlanCsv = async (file: File) => {
    try {
      const text = await decodeFile(file);
      const raw = csvParse(text);
      const cols = ['対象月', 'Project', 'Activity', '全体MH'];
      const h = raw.findIndex((r) => cols.every((c) => r.map(norm).includes(c)));
      if (h < 0) throw new Error('必要列: ' + cols.join(', '));
      const heads = raw[h].map(norm);
      const idx = cols.map((c) => heads.indexOf(c));
      const startIdx = heads.indexOf('Start');
      const sectionIdx = heads.indexOf('Section');
      const statusIdx = heads.findIndex((c) => ['Status', 'ステータス', '状態'].includes(c));

      let nextId = Math.max(1, ...planActivities.map((a) => a.id + 1));
      const map = new Map<string, PlanActivity>();

      for (let i = h + 1; i < raw.length; i++) {
        const v = idx.map((j) => norm(raw[i][j]));
        const m = monthVal(v[0]);
        const mh = parseNumber(v[3]);
        if (!m || !v[1] || !v[2] || mh === null) {
          throw new Error(`${i + 1}行目の値が不正です`);
        }
        const key = JSON.stringify([m, v[1], v[2]]);
        if (!map.has(key)) {
          map.set(key, {
            id: nextId++,
            month: m,
            project: v[1],
            activity: v[2],
            status: statusIdx >= 0 ? normalizeActivityStatus(raw[i][statusIdx]) : 'Open',
            total: 0,
            start: '',
            section: '',
            allocations: [{ member: '', mh: 0 }],
          });
        }
        const item = map.get(key)!;
        item.total += mh;
        item.allocations[0].mh = item.total;
        if (sectionIdx >= 0) item.section = norm(raw[i][sectionIdx]);
        if (statusIdx >= 0 && raw[i][statusIdx]) {
          item.status = normalizeActivityStatus(raw[i][statusIdx]);
        }
        if (startIdx >= 0) {
          const st = norm(raw[i][startIdx]);
          const dv = dateVal(st);
          if (st && dv) item.start = iso(dv);
        }
      }

      const imported = [...map.values()];
      // Also accept optional 担当者 / Man No. columns if present
      const memberIdx = heads.indexOf('メンバー');
      const picIdx = heads.indexOf('担当者');
      const manNoIdx = heads.findIndex((c) =>
        ['Man No.', 'Man No', 'ManNo', '社員番号', 'ID28'].includes(c)
      );
      if (memberIdx >= 0 || picIdx >= 0 || manNoIdx >= 0) {
        const colIx = manNoIdx >= 0 ? manNoIdx : memberIdx >= 0 ? memberIdx : picIdx;
        for (let i = h + 1; i < raw.length; i++) {
          const v = idx.map((j) => norm(raw[i][j]));
          const m = monthVal(v[0]);
          const key = JSON.stringify([m, v[1], v[2]]);
          const item = map.get(key);
          const rawPic = norm(raw[i][colIx]);
          if (item && rawPic) {
            item.allocations = [{ member: resolveMemberKey(rawPic, memberMaster), mh: item.total }];
          }
        }
      }

      const commit = () => {
        onUpdateActivities(imported, 'Planning Activity CSV取り込み');
        if (imported[0]?.month) setPlanMonth(imported[0].month);
        setPlanStatus({
          text: `${file.name} を取り込みました（${imported.length} Activity）`,
          bad: false,
        });
      };

      if (planActivities.length) {
        openModal({
          kind: 'confirm',
          title: 'Activity CSV 取り込み',
          message: '既存PlanningをこのActivity CSVに置き換えますか？',
          confirmLabel: '置き換える',
          onConfirm: commit,
        });
      } else {
        commit();
      }
    } catch (e) {
      setPlanStatus({
        text: `CSV読み込み失敗: ${e instanceof Error ? e.message : String(e)}`,
        bad: true,
      });
    }
  };

  const validateAndBuildTargets = (monthOnly: boolean) => {
    const scope =
      monthOnly && planMonth !== '__ALL__'
        ? planActivities.filter((a) => effectiveActivityMonth(a) === planMonth)
        : planActivities;

    const bad = scope.filter(
      (a) =>
        !monthVal(effectiveActivityMonth(a)) ||
        !a.project.trim() ||
        !a.activity.trim() ||
        !Number.isFinite(a.total) ||
        a.total < 0 ||
        a.allocations.some(
          (x) => !Number.isFinite(x.mh) || x.mh < 0 || (x.mh > 0 && !x.member)
        )
    );
    if (bad.length) {
      return {
        error: `未入力・不正なActivity/担当者があります（${bad.length}件）`,
        rows: [] as TargetRow[],
      };
    }

    const rows: TargetRow[] = [];
    const errors: string[] = [];
    for (const a of scope) {
      const m = effectiveActivityMonth(a);
      for (const x of a.allocations) {
        if (!x.member || x.mh <= 0) continue;
        const mh = targetFor(a, x, projectContracts, costData, memberMaster);
        if (mh === null) {
          errors.push(
            `${a.project} / ${a.activity} / ${formatMemberLabel(x.member, memberMaster)}：${
              targetIssue(a, x, projectContracts, costData, memberMaster) || '入力値不正'
            }`
          );
        } else {
          rows.push({
            month: m,
            project: a.project,
            activity: a.activity,
            member: x.member,
            mh,
          });
        }
      }
    }
    if (errors.length) {
      return { error: `契約形態または単価が未設定: ${errors.join('、')}`, rows: [] as TargetRow[] };
    }
    return { error: '', rows };
  };

  const handleExportTargetCsv = () => {
    const res = validateAndBuildTargets(false);
    if (res.error) {
      setPlanStatus({ text: res.error, bad: true });
      return;
    }
    const out: (string | number)[][] = [
      ['対象月', 'Project', 'Activity', 'メンバー', '目標MH'],
      ...res.rows.map((r) => [
        r.month,
        r.project,
        r.activity,
        formatMemberLabel(r.member, memberMaster),
        r.mh,
      ]),
    ];
    downloadCsv('target.csv', out);
    setPlanStatus({ text: `目標CSVを出力しました（${res.rows.length}行）`, bad: false });
  };

  const handleApplyToDashboard = () => {
    const targetMonth = planMonth === '__ALL__' ? existingPlanMonths[0]?.[0] || '' : planMonth;
    if (!targetMonth) {
      setPlanStatus({ text: '対象月を選択してください', bad: true });
      return;
    }
    const res = validateAndBuildTargets(true);
    if (res.error) {
      setPlanStatus({ text: res.error, bad: true });
      return;
    }
    const current = planActivities.filter((a) => effectiveActivityMonth(a) === targetMonth);
    const incomplete = current.filter(
      (a) => Math.abs(a.total - a.allocations.reduce((v, x) => v + x.mh, 0)) > 0.00001
    );
    const commit = () => {
      onApplyToDashboard(
        targetMonth,
        res.rows.filter((r) => r.month === targetMonth),
        `Planning反映（${targetMonth}）`
      );
      setPlanStatus({
        text: `${targetMonth}の目標を予実画面へ反映しました`,
        bad: false,
      });
    };
    if (incomplete.length) {
      openModal({
        kind: 'confirm',
        title: '予実画面への反映確認',
        message: `${incomplete.length}件のActivityに未割当または超過があります。割当済みMHのみ予実画面に反映しますか？`,
        confirmLabel: '反映する',
        onConfirm: commit,
      });
    } else {
      commit();
    }
  };

  const handleExportDailyCsv = () => {
    const lines: (string | number)[][] = [['対象月', 'メンバー', '日付', '計画MH']];
    for (const name of dailyNames) {
      const row = dailyGrid.result.get(name) || {};
      const label = formatMemberLabel(name, memberMaster);
      for (const d of dailyGrid.dates) {
        const key = dailyKey(dailyGrid.month, effectiveDailySection, name, d);
        const n = Object.hasOwn(dailyOverrides, key) ? dailyOverrides[key] : row[d] || 0;
        lines.push([dailyGrid.month, label, d, n]);
      }
    }
    downloadCsv(`daily_mh_${dailyGrid.month}.csv`, lines);
  };

  const cellWidthClass =
    cellDensity === 'compact'
      ? 'min-w-[42px] w-[42px]'
      : cellDensity === 'standard'
        ? 'min-w-[54px] w-[54px]'
        : 'min-w-[68px] w-[68px]';

  // Section lookup fallback notice helper for daily view (informational)
  const secMap = useMemo(() => dailySectionMap(actuals, memberMaster), [actuals, memberMaster]);

  const ganttAndDailyContent = (
    <div className="space-y-4">
      {/* Activity ガントチャート（日単位タイムライン） */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setShowGantt((v) => !v)}
              className="inline-flex items-center gap-1.5 text-base font-bold text-slate-900 hover:text-[#2459ac]"
            >
              {showGantt ? (
                <ChevronDown className="h-4 w-4 text-slate-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-500" />
              )}
              <span>Activity ガントチャート（必要MH予測から自動計算）</span>
            </button>
            <span className="text-xs font-medium text-slate-500">1日7MH・土日祝休み</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setGanttScope('all');
                  setGanttFrom('');
                  setGanttTo('');
                }}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  ganttScope === 'all'
                    ? 'bg-[#2459ac] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                全Activity ({planActivities.filter((a) => a.start).length}件)
              </button>
              <button
                type="button"
                onClick={() => {
                  setGanttScope('month');
                  setGanttFrom('');
                  setGanttTo('');
                }}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  ganttScope === 'month'
                    ? 'bg-[#2459ac] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                選択月のみ
              </button>
            </div>
            <button
              type="button"
              onClick={() => setIsWorkspaceExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {isWorkspaceExpanded ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  通常表示に戻す
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  チャート＆日割り表を最大化
                </>
              )}
            </button>
          </div>
        </div>

        {showGantt ? (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                  Section
                  <select
                    aria-label="ガントチャート Sectionフィルター"
                    value={effectiveGanttSection}
                    onChange={(e) => {
                      setGanttSection(e.target.value);
                      setGanttFrom('');
                      setGanttTo('');
                    }}
                    className="min-w-[110px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    <option value="">すべて</option>
                    {dailySectionsList.map((v) => (
                      <option key={v} value={v}>
                        {v === '__unset__' ? '未設定' : v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                  メンバー
                  <select
                    aria-label="ガントチャート メンバーフィルター"
                    value={effectiveGanttMember}
                    onChange={(e) => {
                      setGanttMember(e.target.value);
                      setGanttFrom('');
                      setGanttTo('');
                    }}
                    className="min-w-[165px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    <option value="">すべて</option>
                    {ganttMemberOptions.map((m) => (
                      <option key={m} value={m}>
                        {formatMemberLabel(m, memberMaster)}
                      </option>
                    ))}
                    {ganttHasUnsetMember ? <option value="__unset__">担当者未選択</option> : null}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                  Project
                  <select
                    aria-label="ガントチャート Projectフィルター"
                    value={effectiveGanttProject}
                    onChange={(e) => {
                      setGanttProject(e.target.value);
                      setGanttFrom('');
                      setGanttTo('');
                    }}
                    className="min-w-[130px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    <option value="">すべて</option>
                    {ganttProjectOptions.map((p) => (
                      <option key={p} value={p}>
                        {projectNames[p] ? `${p} (${projectNames[p]})` : p}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                  表示開始日
                  <input
                    type="date"
                    value={effectiveGanttRange.from}
                    onChange={(e) => setGanttFrom(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 font-mono-num"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                  表示終了日
                  <input
                    type="date"
                    value={effectiveGanttRange.to}
                    onChange={(e) => setGanttTo(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 font-mono-num"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setGanttFrom('');
                    setGanttTo('');
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  全期間表示
                </button>
                {effectiveGanttSection || effectiveGanttMember || effectiveGanttProject ? (
                  <button
                    type="button"
                    onClick={() => {
                      setGanttSection('');
                      setGanttMember('');
                      setGanttProject('');
                      setGanttFrom('');
                      setGanttTo('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    絞り込み解除
                  </button>
                ) : null}
              </div>
              <p className="text-xs text-slate-500">
                1日7MHで営業日基準に完了予定日を計算（並行実行・日本の祝日2026–2027＋1/15休業対応）
              </p>
            </div>

            {ganttItems.length !== validGanttItems.length ? (
              <p className="text-xs font-medium text-amber-700">
                祝日データの対象外年、または計算不能のActivityがあります。
              </p>
            ) : null}

            {effectiveGanttRange.days > 730 ? (
              <p className="text-xs font-medium text-rose-600">
                表示範囲は730日以内にしてください
              </p>
            ) : (
              <div className="wide-scroll max-h-[460px] overflow-auto rounded-lg border border-slate-200">
                <table
                  className="w-full table-fixed border-collapse text-xs"
                  style={{ minWidth: `${440 + effectiveGanttRange.dayCols.length * 28}px` }}
                >
                  <colgroup>
                    <col className="w-[230px]" />
                    <col className="w-[82px]" />
                    <col className="w-[82px]" />
                    <col className="w-[46px]" />
                    {effectiveGanttRange.dayCols.map((d) => (
                      <col key={iso(d)} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                      <th className="sticky left-0 top-0 z-30 w-[230px] border-r border-slate-200 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                        Project / Activity（担当）
                      </th>
                      <th className="sticky top-0 z-20 w-[82px] border-r border-slate-200 bg-slate-100 px-1.5 py-2 text-center font-semibold">
                        開始
                      </th>
                      <th className="sticky top-0 z-20 w-[82px] border-r border-slate-200 bg-slate-100 px-1.5 py-2 text-center font-semibold">
                        終了予定
                      </th>
                      <th className="sticky top-0 z-20 w-[46px] border-r border-slate-200 bg-slate-100 px-1.5 py-2 text-right font-semibold">
                        営業日
                      </th>
                      {effectiveGanttRange.dayCols.map((d) => {
                        const dIso = iso(d);
                        const wd = ['日', '月', '火', '水', '木', '金', '土'][d.getUTCDay()];
                        const isOff = !workday(d);
                        const isFirst = d.getUTCDate() === 1;
                        return (
                          <th
                            key={dIso}
                            title={dIso}
                            className={`sticky top-0 z-20 border-r border-slate-200/80 px-0.5 py-1 text-center font-mono-num text-[10px] ${
                              isOff
                                ? 'bg-slate-200/90 text-slate-500'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            <div className="font-bold">
                              {isFirst ? `${d.getUTCMonth() + 1}/1` : d.getUTCDate()}
                            </div>
                            <div className="text-[9px] font-normal">{wd}</div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {validGanttItems.length && effectiveGanttRange.fromD ? (
                      validGanttItems.map(({ a, finish }) => {
                        const startD = dateVal(a.start)!;
                        const endD = dateVal(finish)!;
                        const begin = Math.max(
                          0,
                          Math.round(
                            (startD.getTime() - effectiveGanttRange.fromD!.getTime()) / 86400000
                          )
                        );
                        const end = Math.min(
                          effectiveGanttRange.days,
                          Math.round(
                            (endD.getTime() - effectiveGanttRange.fromD!.getTime()) / 86400000
                          ) + 1
                        );
                        const workDays = Math.ceil(a.total / 7);
                        const colors = projectColors(a.project);
                        const picKey = a.allocations[0]?.member || '';
                        const pic = picKey ? formatMemberLabel(picKey, memberMaster) : '未割当';
                        const totalCols = effectiveGanttRange.dayCols.length;
                        const rowStatus = normalizeActivityStatus(a.status);

                        return (
                          <tr key={a.id} className="border-b border-slate-100 hover:bg-slate-50/80">
                            <td className="sticky left-0 z-10 w-[230px] border-r border-slate-200 bg-white px-2.5 py-1.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <ProjectChip code={a.project} projectNames={projectNames} />
                                {rowStatus ? (
                                  <span
                                    className={`rounded px-1 py-0.5 text-[10px] font-semibold ${STATUS_TAG_CLASS[rowStatus]}`}
                                  >
                                    {rowStatus}
                                  </span>
                                ) : null}
                                <span className="truncate text-[11px] font-medium text-slate-500">
                                  {pic} · <span className="font-mono-num">{nf.format(a.total)} MH</span>
                                </span>
                              </div>
                              <div className="mt-0.5 truncate font-medium text-slate-800" title={a.activity}>
                                {a.activity}
                              </div>
                            </td>
                            <td className="border-r border-slate-100 px-1 py-1.5 text-center font-mono-num text-[11px] whitespace-nowrap text-slate-600">
                              {a.start}
                            </td>
                            <td className="border-r border-slate-100 px-1 py-1.5 text-center font-mono-num text-[11px] whitespace-nowrap text-slate-600">
                              {finish}
                            </td>
                            <td className="border-r border-slate-200 px-1.5 py-1.5 text-right font-mono-num text-[11px] font-semibold text-slate-700">
                              {workDays}
                            </td>
                            <td colSpan={Math.max(1, totalCols)} className="relative p-0">
                              <div className="relative flex h-9 w-full">
                                {effectiveGanttRange.dayCols.map((d) => {
                                  const dIso = iso(d);
                                  const isOff = !workday(d);
                                  return (
                                    <div
                                      key={dIso}
                                      className={`h-full flex-1 border-r border-slate-100 ${
                                        isOff ? 'bg-slate-100/80' : ''
                                      }`}
                                    />
                                  );
                                })}
                                {end > begin && totalCols > 0 ? (
                                  <div
                                    title={`${a.project} / ${a.activity}${rowStatus ? ` [${rowStatus}]` : ''} (${pic}): ${a.start} ～ ${finish} (${nf.format(a.total)} MH)`}
                                    style={{
                                      left: `${(100 * begin) / totalCols}%`,
                                      width: `${(100 * (end - begin)) / totalCols}%`,
                                      backgroundColor: colors?.color || '#2459ac',
                                    }}
                                    className="absolute top-2 h-5 rounded-md px-1.5 text-[10px] font-semibold leading-5 text-white shadow-xs truncate"
                                  >
                                    {a.activity}
                                  </div>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          開始日と必要MHを入力するとガントが表示されます。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* メンバー別 日次MH計画（日割り表） */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              メンバー別 日次MH計画（日割り表）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              PIC × 日付 / 稼働日に7MHずつ自動配分。重複日別合算でピークを赤表示。各日セルは直接編集可能（ブラウザ保存）。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {(
                [
                  ['compact', 'コンパクト'],
                  ['standard', '標準'],
                  ['wide', 'ワイド'],
                ] as [CellDensity, string][]
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setCellDensity(mode)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    cellDensity === mode
                      ? 'bg-[#2459ac] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIsWorkspaceExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {isWorkspaceExpanded ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  通常幅に戻す
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  画面全体で大きく表示
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Section
              <select
                aria-label="日割り Sectionフィルター"
                value={effectiveDailySection}
                onChange={(e) => setDailySection(e.target.value)}
                className="min-w-[110px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value="">すべて</option>
                {dailySectionsList.map((v) => (
                  <option key={v} value={v}>
                    {v === '__unset__' ? '未設定' : v}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              メンバー
              <select
                aria-label="日割り メンバーフィルター"
                value={effectiveDailyMember}
                onChange={(e) => setDailyMember(e.target.value)}
                className="min-w-[165px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value="">すべて（{allDailyNames.length}名）</option>
                {allDailyNames.map((name) => (
                  <option key={name} value={name}>
                    {formatMemberLabel(name, memberMaster)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              表示月
              <input
                type="month"
                value={dailyMonth}
                onChange={(e) => setDailyMonth(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 font-mono-num"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              上限MH/日
              <input
                type="number"
                min={0.1}
                max={24}
                step={0.5}
                value={dailyLimit}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n > 0) setDailyLimit(n);
                }}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 font-mono-num"
              />
            </label>
            <button
              type="button"
              onClick={() =>
                openModal({
                  kind: 'confirm',
                  title: '日別MHの再計算',
                  message: `${dailyMonth} の日別手入力を消去し、Activityから再計算しますか？`,
                  confirmLabel: '再計算する',
                  danger: true,
                  onConfirm: () => onClearDailyMonthOverrides(dailyMonth),
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Activityから再計算
            </button>
            <button
              type="button"
              onClick={handleExportDailyCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              日別MHをCSV出力
            </button>
          </div>

          <p aria-live="polite" className="text-xs font-semibold text-slate-700 font-mono-num">
            {dailyGrid.dates.length
              ? `${dailyGrid.month} / ${dailyNames.length}名 / ${Number(dailyGrandTotal.toFixed(2))} MH（赤色は1日${dailyLimit}MH超過）`
              : '対象月を選択してください'}
          </p>
        </div>

        <div
          className={`wide-scroll mt-3 overflow-auto rounded-lg border border-slate-200 ${
            isWorkspaceExpanded ? 'max-h-[calc(100vh-290px)]' : 'max-h-[540px]'
          }`}
        >
          <table className="w-full min-w-max border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-30 min-w-[190px] max-w-[240px] border-b border-r border-slate-600/30 bg-[#1e3a5f] px-3 py-2 text-left font-bold text-white">
                  PIC
                </th>
                <th className="sticky left-[190px] top-0 z-30 min-w-[74px] border-b border-r border-slate-600/30 bg-[#244875] px-2.5 py-2 text-right font-bold text-white">
                  月合計
                </th>
                {dailyGrid.dates.map((d) => {
                  const x = dateVal(d)!;
                  const wd = ['日', '月', '火', '水', '木', '金', '土'][x.getUTCDay()];
                  const off = !workday(x);
                  return (
                    <th
                      key={d}
                      title={d}
                      className={`sticky top-0 z-20 border-b border-r border-slate-600/25 px-1 py-1.5 text-center font-mono-num font-semibold text-white ${cellWidthClass} ${
                        off ? 'bg-[#334e70]' : 'bg-[#24527b]'
                      }`}
                    >
                      <div>{Number(d.slice(-2))}</div>
                      <div className="text-[10px] font-normal opacity-90">{wd}</div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {dailyNames.map((name) => {
                const label = formatMemberLabel(name, memberMaster);
                const row = dailyGrid.result.get(name) || {};
                let sum = 0;
                const rowVals = dailyGrid.dates.map((d) => {
                  const key = dailyKey(dailyGrid.month, effectiveDailySection, name, d);
                  const raw = Object.hasOwn(dailyOverrides, key)
                    ? Number(dailyOverrides[key])
                    : row[d] || 0;
                  const n = Number.isFinite(raw) ? raw : 0;
                  sum += n;
                  return { d, key, n, isOverride: Object.hasOwn(dailyOverrides, key) };
                });

                return (
                  <tr key={name} className="hover:brightness-98">
                    <th className="sticky left-0 z-10 min-w-[190px] max-w-[240px] border-b border-r border-slate-200 bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-800">
                      <div className="truncate" title={label}>
                        {label}
                      </div>
                    </th>
                    <td className="sticky left-[190px] z-10 min-w-[74px] border-b border-r border-slate-200 bg-[#e8f0fa] px-2.5 py-1.5 text-right font-mono-num font-bold text-slate-900">
                      {Number(sum.toFixed(2))}
                    </td>
                    {rowVals.map(({ d, key, n, isOverride }) => {
                      const off = !workday(dateVal(d));
                      const over = n > dailyLimit;
                      const cellBg = over
                        ? 'bg-[#ffb3b3] text-[#800b12] font-bold'
                        : off
                          ? 'bg-[#e9edf2] text-[#526075]'
                          : n > 0
                            ? 'bg-[#fff3a6] text-slate-900 font-medium'
                            : 'bg-white text-slate-400';

                      return (
                        <td
                          key={d}
                          className={`border-b border-r border-slate-200 p-0.5 ${cellWidthClass} ${cellBg}`}
                        >
                          <input
                            aria-label={`${label} ${d} MH`}
                            type="number"
                            min={0}
                            max={1000}
                            step={0.5}
                            value={Number(n.toFixed(3))}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (
                                e.target.value.trim() === '' ||
                                !Number.isFinite(val) ||
                                val < 0 ||
                                val > 1000
                              ) {
                                return;
                              }
                              onUpdateDailyOverride(key, val);
                            }}
                            title={isOverride ? '手入力値（保存済み）' : undefined}
                            className={`w-full rounded bg-transparent py-1 text-center font-mono-num text-xs focus:bg-white focus:text-slate-900 focus:outline-2 focus:outline-[#2563eb] ${
                              isOverride ? 'underline decoration-[#2459ac]/60 decoration-dotted' : ''
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}

              {/* 合計MH行 */}
              <tr>
                <th className="sticky left-0 z-10 border-b border-r border-slate-300 bg-[#e8f0fa] px-3 py-2 text-left font-bold text-slate-900">
                  合計MH
                </th>
                <td className="sticky left-[190px] z-10 border-b border-r border-slate-300 bg-[#dce8f8] px-2.5 py-2 text-right font-mono-num font-bold text-slate-900">
                  {Number(dailyGrandTotal.toFixed(2))}
                </td>
                {dailyGrid.dates.map((d) => {
                  const val = dailyTotalsByDate[d] || 0;
                  return (
                    <td
                      key={d}
                      className={`border-b border-r border-slate-200 bg-[#e8f0fa] px-1 py-2 text-center font-mono-num font-bold text-slate-900 ${cellWidthClass}`}
                    >
                      {Number(val.toFixed(2))}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>

        <p className="mt-2.5 text-xs text-slate-500">
          灰色：土日・祝日・1/15（初期0MH） / 黄色：上限以内で稼働あり / 赤：日別上限超過。休日セルも例外対応のため編集できます。Statusが HOLD / Close のActivityは日割りMHの自動計算から除外されます。日本の祝日データは2026・2027年のみ内蔵。
          {secMap.size > 0 && effectiveDailySection
            ? `（Section ${effectiveDailySection} 対象）`
            : ''}
        </p>
      </section>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Fullscreen Overlay when expanded */}
      {isWorkspaceExpanded ? (
        <div className="fixed inset-0 z-40 overflow-auto bg-slate-100 p-4">
          <div className="mb-3 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <CalendarRange className="h-4 w-4 text-[#2459ac]" />
              <span>ワイド表示：Activity ガントチャート &amp; メンバー別 日次MH計画</span>
            </div>
            <button
              type="button"
              onClick={() => setIsWorkspaceExpanded(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2459ac] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d488c]"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              拡大表示を閉じる
            </button>
          </div>
          {ganttAndDailyContent}
        </div>
      ) : null}

      {/* ヘッダー・コントロールバー */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-slate-900">
              Planning | Activity別アサイン計画
            </h2>
            <button
              type="button"
              onClick={() => setAutoSyncPlanning(!autoSyncPlanning)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                autoSyncPlanning
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-300 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
              title="ONのとき、Planningの変更が予実ダッシュボード・目標Activity内訳に即時反映されます"
            >
              <Link2 className="h-3.5 w-3.5" />
              予実ダッシュボード自動連携: {autoSyncPlanning ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoDashboard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1d488c] hover:bg-blue-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              予実ダッシュボードで確認
            </button>
            <button
              type="button"
              onClick={() => setImportDrawerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {importDrawerOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              CSV取込・目標から作成
            </button>
            {!autoSyncPlanning ? (
              <button
                type="button"
                onClick={handleApplyToDashboard}
                className="rounded-lg bg-[#2459ac] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d488c]"
              >
                予実画面に反映
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleExportTargetCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              target.csv出力
            </button>
            <button
              type="button"
              onClick={() => {
                onPublishPublicData('Planningから出力');
                setPlanStatus({
                  text: '公開用public_data.jsを出力しました。共有フォルダに配置すると他の閲覧者に反映されます。',
                  bad: false,
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              public_data.js出力
            </button>
          </div>
        </div>

        {importDrawerOpen ? (
          <div className="mt-3 grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 lg:grid-cols-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragPlan(true);
              }}
              onDragLeave={() => setDragPlan(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragPlan(false);
                const f = [...e.dataTransfer.files].find((x) =>
                  x.name.toLowerCase().endsWith('.csv')
                );
                if (f) void handleImportPlanCsv(f);
              }}
              className={`rounded-xl border-2 border-dashed p-3.5 ${
                dragPlan ? 'border-[#2459ac] bg-blue-50' : 'border-slate-300 bg-slate-50/70'
              }`}
            >
              <input
                ref={planFileRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleImportPlanCsv(f);
                }}
              />
              <div className="flex items-center justify-between">
                <strong className="text-xs text-slate-800">Activity List CSV</strong>
                <button
                  type="button"
                  onClick={() => planFileRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md bg-[#2459ac] px-2.5 py-1 text-xs font-semibold text-white"
                >
                  <Upload className="h-3 w-3" />
                  CSV選択
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                列: 対象月, Project, Activity, 全体MH（任意: Start）
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragMemberCsv(true);
              }}
              onDragLeave={() => setDragMemberCsv(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragMemberCsv(false);
                const f = [...e.dataTransfer.files].find((x) =>
                  x.name.toLowerCase().endsWith('.csv')
                );
                if (f) void onUploadMemberListCsv(f);
              }}
              className={`rounded-xl border-2 border-dashed p-3.5 ${
                dragMemberCsv ? 'border-[#2459ac] bg-blue-50' : 'border-slate-300 bg-slate-50/70'
              }`}
            >
              <div className="flex items-center justify-between">
                <strong className="text-xs text-slate-800">
                  メンバーList CSV（{Object.keys(memberMaster).length}名登録）
                </strong>
                <button
                  type="button"
                  onClick={() => memberFileRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md bg-[#2459ac] px-2.5 py-1 text-xs font-semibold text-white"
                >
                  <Upload className="h-3 w-3" />
                  CSV選択
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                列: Man No., Name（任意: Section）。Man No.をキーに名前を結合表示します。
              </p>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between">
                <strong className="text-xs text-slate-800">既存目標から計画を作成</strong>
                <button
                  type="button"
                  onClick={handleImportTarget}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  現在の目標CSVを取り込む
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                同じ月・Project・Activityの行を合算し、割当も引き継ぎます。
              </p>
            </div>
          </div>
        ) : null}

        {/* 月・基準・追加コントロール */}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              対象月
              <input
                type="month"
                value={planMonth === '__ALL__' ? '' : planMonth}
                onChange={(e) => setPlanMonth(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 font-mono-num"
              />
            </label>

            {existingPlanMonths.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                <span className="text-xs text-slate-500">登録月:</span>
                {existingPlanMonths.map(([m, cnt]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPlanMonth(m)}
                    className={`rounded-md border px-2 py-1 text-xs font-semibold font-mono-num transition ${
                      planMonth === m
                        ? 'border-[#2459ac] bg-blue-50 text-[#1d488c]'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m} ({cnt}件)
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPlanMonth('__ALL__')}
                  className={`rounded-md border px-2 py-1 text-xs font-semibold transition ${
                    planMonth === '__ALL__'
                      ? 'border-[#2459ac] bg-blue-50 text-[#1d488c]'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  すべて ({planActivities.length}件)
                </button>
              </div>
            ) : null}

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              負荷基準 MH/月
              <input
                type="number"
                min={1}
                max={1000}
                step={1}
                value={planCapacity}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n > 0) setPlanCapacity(n);
                }}
                className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 font-mono-num"
              />
            </label>

            <button
              type="button"
              onClick={() =>
                onAddActivity(planMonth === '__ALL__' ? '2026-12' : planMonth || '2026-12')
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              ＋Activity追加
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <input
              ref={memberFileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onUploadMemberListCsv(f);
              }}
            />
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Man No.（任意）
              <input
                type="text"
                maxLength={32}
                value={newMemberManNo}
                onChange={(e) => setNewMemberManNo(e.target.value)}
                placeholder="例: AC071"
                className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num text-xs text-slate-900"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              新メンバー名
              <input
                type="text"
                maxLength={100}
                value={newMemberInput}
                onChange={(e) => setNewMemberInput(e.target.value)}
                placeholder="氏名を入力"
                className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                const name = norm(newMemberInput);
                const manNo = norm(newMemberManNo);
                if (!name) {
                  setPlanStatus({ text: '追加するメンバー名を入力してください', bad: true });
                  return;
                }
                onAddMember(name, manNo || undefined);
                setNewMemberInput('');
                setNewMemberManNo('');
                setPlanStatus({
                  text: `${manNo ? `${manNo} ${name}` : name} をメンバー候補に追加しました`,
                  bad: false,
                });
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              ＋メンバー追加
            </button>
            <button
              type="button"
              onClick={() => memberFileRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1d488c] hover:bg-blue-100"
              title="Man No.と氏名のメンバーList CSVを取り込みます"
            >
              <Upload className="h-3.5 w-3.5" />
              メンバーCSV読込 ({Object.keys(memberMaster).length}名)
            </button>
          </div>
        </div>

        {planStatus.text ? (
          <p
            aria-live="polite"
            className={`mt-2.5 text-xs font-medium ${
              planStatus.bad ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {planStatus.text}
          </p>
        ) : null}
      </section>

      {/* Activity割り振り + 開閉可能 メンバー別負荷 */}
      <div
        className={`grid grid-cols-1 gap-4 ${
          showLoadSidebar ? '2xl:grid-cols-[minmax(0,1fr)_310px]' : ''
        }`}
      >
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-bold text-slate-900">Activity割り振り</h2>
              <span className="text-xs font-medium text-slate-500 font-mono-num">
                {displayedActivities.length === activeActivities.length
                  ? `${activeActivities.length} Activity`
                  : `${displayedActivities.length} / ${activeActivities.length} Activity`}
              </span>
              {chosenGroup ? (
                <button
                  type="button"
                  onClick={() => setChosenGroup(null)}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1d488c] hover:bg-blue-100"
                >
                  集計選択中（解除）
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {sectionFilter ||
              memberFilter ||
              projectFilter ||
              statusFilter ||
              planGroupMode !== 'default' ||
              planSortBy !== 'default' ||
              chosenGroup ? (
                <button
                  type="button"
                  onClick={() => {
                    setSectionFilter('');
                    setMemberFilter('');
                    setProjectFilter('');
                    setStatusFilter('');
                    setPlanGroupMode('default');
                    setPlanSortBy('default');
                    setChosenGroup(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  条件リセット
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setShowLoadSidebar((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {showLoadSidebar ? (
                  <>
                    <PanelRightClose className="h-3.5 w-3.5" />
                    メンバー別負荷を隠す（表を全幅表示）
                  </>
                ) : (
                  <>
                    <PanelRightOpen className="h-3.5 w-3.5" />
                    メンバー別負荷を表示
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 予実ダッシュボードと同様のフィルター＆集計・並び順コントロール */}
          <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                Section
                <select
                  aria-label="Planning Sectionフィルター"
                  value={sectionFilter}
                  onChange={(e) => {
                    setSectionFilter(e.target.value);
                    setChosenGroup(null);
                  }}
                  className="min-w-[110px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="">すべて</option>
                  {filterSectionOptions.map((s) => (
                    <option key={s} value={s}>
                      {s === '__unset__' ? '未設定' : s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                メンバー
                <select
                  aria-label="Planning メンバーフィルター"
                  value={memberFilter}
                  onChange={(e) => {
                    setMemberFilter(e.target.value);
                    setChosenGroup(null);
                  }}
                  className="min-w-[165px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="">すべて</option>
                  {filterMemberOptions.map((m) => (
                    <option key={m} value={m}>
                      {formatMemberLabel(m, memberMaster)}
                    </option>
                  ))}
                  {activeActivities.some((a) => !a.allocations[0]?.member) ? (
                    <option value="__unset__">担当者未選択</option>
                  ) : null}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                Project
                <select
                  aria-label="Planning Projectフィルター"
                  value={projectFilter}
                  onChange={(e) => {
                    setProjectFilter(e.target.value);
                    setChosenGroup(null);
                  }}
                  className="min-w-[140px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="">すべて</option>
                  {filterProjectOptions.map((p) => (
                    <option key={p} value={p}>
                      {projectNames[p] ? `${p} (${projectNames[p]})` : p}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                Status
                <select
                  aria-label="Activity Statusフィルター"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-w-[115px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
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

              <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                集計・グループ順
                <select
                  aria-label="Planning 集計・グループ順"
                  value={planGroupMode}
                  onChange={(e) => {
                    setPlanGroupMode(e.target.value as PlanGroupMode);
                    setChosenGroup(null);
                  }}
                  className="min-w-[165px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                >
                  <option value="default">登録順（明細のみ）</option>
                  <option value="both">メンバー × Project</option>
                  <option value="projectMember">Project × メンバー</option>
                  <option value="member">メンバーのみ（メンバー別）</option>
                  <option value="project">Projectのみ（Project別）</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                並び順
                <select
                  aria-label="Planning 並び順"
                  value={planSortBy}
                  onChange={(e) => setPlanSortBy(e.target.value as PlanSortBy)}
                  className="min-w-[140px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="default">標準（名称 / 登録順）</option>
                  <option value="startAsc">Start（早い順）</option>
                  <option value="mhDesc">全体MH（多い順）</option>
                  <option value="mhAsc">全体MH（少ない順）</option>
                  <option value="status">Status順</option>
                </select>
              </label>
            </div>

            {filterProjectOptions.length > 0 ? (
              <div
                role="group"
                aria-label="Planning Projectクイックフィルター"
                className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200/80 pt-2.5"
              >
                <button
                  type="button"
                  aria-pressed={!projectFilter}
                  onClick={() => {
                    setProjectFilter('');
                    setChosenGroup(null);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    !projectFilter
                      ? 'border-[#2459ac] bg-blue-50 text-[#1d488c] ring-1 ring-[#2459ac]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  すべて
                </button>
                {filterProjectOptions.map((id) => {
                  const active = projectFilter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setProjectFilter(active ? '' : id);
                        setChosenGroup(null);
                      }}
                      className={`rounded-lg border p-0.5 transition ${
                        active
                          ? 'border-[#2459ac] bg-blue-50 ring-1 ring-[#2459ac]'
                          : 'border-slate-200 bg-white hover:bg-slate-100'
                      }`}
                    >
                      <ProjectChip code={id} projectNames={projectNames} />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* 集計サマリー（メンバー × Project / Project × メンバー / メンバーのみ / Projectのみ） */}
          {planGroupMode !== 'default' ? (
            <div className="mb-3 max-h-[250px] overflow-auto rounded-lg border border-blue-200/80 bg-blue-50/20">
              <table className="w-full min-w-[640px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100 text-slate-600">
                    <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                      {planGroupMode === 'projectMember' || planGroupMode === 'project'
                        ? 'Project（ID8）'
                        : 'メンバー'}
                    </th>
                    <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-left font-semibold">
                      {planGroupMode === 'projectMember'
                        ? 'メンバー'
                        : planGroupMode === 'project'
                          ? '担当人数'
                          : planGroupMode === 'member'
                            ? 'Project数'
                            : 'Project（ID8）'}
                    </th>
                    <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-right font-semibold">
                      件数
                    </th>
                    <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-right font-semibold">
                      全体MH合計
                    </th>
                    <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-right font-semibold">
                      Target MH合計
                    </th>
                    {costMaster ? (
                      <th className="sticky top-0 bg-slate-100 px-2.5 py-2 text-right font-semibold">
                        予定コスト合計
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {groupedSummaryRows.length ? (
                    groupedSummaryRows.map((g, idx) => {
                      const isProjectFirst =
                        planGroupMode === 'projectMember' || planGroupMode === 'project';
                      const pStyle = projectColors(g.project);
                      const isSelected =
                        chosenGroup !== null &&
                        (planGroupMode === 'member'
                          ? chosenGroup.member === g.member
                          : planGroupMode === 'project'
                            ? chosenGroup.project === g.project
                            : chosenGroup.member === g.member && chosenGroup.project === g.project);

                      const handleSelectGroup = () => {
                        if (isSelected) {
                          setChosenGroup(null);
                          return;
                        }
                        if (planGroupMode === 'member') {
                          setChosenGroup({ member: g.member });
                        } else if (planGroupMode === 'project') {
                          setChosenGroup({ project: g.project });
                        } else {
                          setChosenGroup({ member: g.member, project: g.project });
                        }
                      };

                      return (
                        <tr
                          key={`${g.member}-${g.project}-${idx}`}
                          className={`border-b border-slate-100 transition ${
                            isSelected ? 'bg-blue-50 ring-2 ring-inset ring-[#2459ac]' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-2.5 py-1.5 text-left">
                            <button
                              type="button"
                              onClick={handleSelectGroup}
                              style={
                                isProjectFirst && pStyle
                                  ? { backgroundColor: pStyle.chip, borderColor: pStyle.color }
                                  : undefined
                              }
                              className={`rounded-md border px-2 py-0.5 text-xs font-bold transition ${
                                isProjectFirst && pStyle
                                  ? 'text-slate-900 hover:brightness-95'
                                  : 'border-slate-200 bg-slate-100 text-[#1c457e] hover:bg-blue-50'
                              }`}
                            >
                              {isProjectFirst
                                ? g.project
                                  ? g.project + (projectNames[g.project] ? ` / ${projectNames[g.project]}` : '')
                                  : 'Project未設定'
                                : g.member
                                  ? formatMemberLabel(g.member, memberMaster)
                                  : '担当者未選択'}
                            </button>
                          </td>
                          <td className="px-2.5 py-1.5 text-left text-slate-700">
                            {planGroupMode === 'projectMember' ? (
                              g.member ? (
                                formatMemberLabel(g.member, memberMaster)
                              ) : (
                                <span className="text-slate-400">担当者未選択</span>
                              )
                            ) : planGroupMode === 'project' ? (
                              <span className="font-mono-num">{g.members.size}名</span>
                            ) : planGroupMode === 'member' ? (
                              <span className="font-mono-num">{g.projects.size}件</span>
                            ) : g.project ? (
                              <ProjectChip code={g.project} projectNames={projectNames} />
                            ) : (
                              <span className="text-slate-400">Project未設定</span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num text-slate-700">
                            {g.count}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num font-semibold text-slate-900">
                            {nf.format(g.estimateMh)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num font-bold text-slate-900">
                            {g.targetValid ? nf.format(g.targetMh) : `※ ${nf.format(g.targetMh)}`}
                          </td>
                          {costMaster ? (
                            <td className="px-2.5 py-1.5 text-right font-mono-num text-slate-700">
                              {moneyFmt.format(g.cost)}
                            </td>
                          ) : null}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td
                        colSpan={costMaster ? 6 : 5}
                        className="px-3 py-4 text-center text-slate-400"
                      >
                        該当データなし
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className="wide-scroll max-h-[520px] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[1060px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-slate-600">
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-left font-semibold">
                    Project
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-left font-semibold">
                    Activity
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-left font-semibold">
                    Status
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-right font-semibold">
                    全体MH（必要MH予測）
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-left font-semibold">
                    Start
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-left font-semibold">
                    完了予定
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-left font-semibold">
                    担当者
                  </th>
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-right font-semibold">
                    Target MH
                  </th>
                  {costMaster ? (
                    <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-right font-semibold">
                      予定コスト
                    </th>
                  ) : null}
                  <th className="sticky top-0 bg-slate-100 px-2.5 py-2.5 text-right font-semibold">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayedActivities.length ? (
                  displayedActivities.map((a) => {
                    const x = a.allocations[0] || { member: '', mh: a.total };
                    const finish = scheduleFinish(a.start, a.total);
                    const tgt = targetFor(a, x, projectContracts, costData, memberMaster);
                    const issue = targetIssue(a, x, projectContracts, costData, memberMaster);
                    const contract = projectContracts[a.project] || '契約未設定';
                    const pColors = projectColors(a.project);
                    const memberRate = costMaster ? rateFor(x.member, costData, memberMaster) : null;
                    const statusVal = normalizeActivityStatus(a.status);

                    const isFocused = focusedPlanId === a.id;
                    return (
                      <tr
                        key={a.id}
                        data-plan-id={a.id}
                        className={`border-b border-slate-100 transition ${
                          isFocused
                            ? 'bg-blue-50/90 ring-2 ring-inset ring-[#2459ac]'
                            : statusVal === 'Close'
                              ? 'bg-slate-50/60 hover:bg-slate-100/70'
                              : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="px-2 py-2">
                          <div className="flex flex-col gap-1">
                            <span
                              className="inline-flex w-fit items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={
                                pColors
                                  ? { backgroundColor: pColors.chip, color: '#1e293b' }
                                  : { backgroundColor: '#f1f5f9', color: '#475569' }
                              }
                            >
                              {contract}
                              {projectNames[a.project] ? ` · ${projectNames[a.project]}` : ''}
                            </span>
                            <input
                              type="text"
                              value={a.project}
                              onChange={(e) => handleActivityChange(a.id, 'project', e.target.value)}
                              className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                            />
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={a.activity}
                            onChange={(e) => handleActivityChange(a.id, 'activity', e.target.value)}
                            className="w-full min-w-[160px] rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <select
                            aria-label={`${a.activity || 'Activity'} Status`}
                            value={statusVal}
                            onChange={(e) => handleActivityChange(a.id, 'status', e.target.value)}
                            className={`w-24 rounded-md border px-2 py-1.5 text-xs transition ${STATUS_SELECT_CLASS[statusVal]}`}
                          >
                            {ACTIVITY_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={a.total}
                            onChange={(e) => handleActivityChange(a.id, 'total', e.target.value)}
                            className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right font-mono-num text-xs text-slate-900"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="date"
                            value={a.start || ''}
                            onChange={(e) => handleActivityChange(a.id, 'start', e.target.value)}
                            className="w-30 rounded-md border border-slate-300 bg-white px-1.5 py-1.5 font-mono-num text-xs text-slate-900"
                          />
                        </td>
                        <td className="px-2.5 py-2 font-mono-num text-slate-600">
                          {finish || '—'}
                        </td>
                        <td className="px-2.5 py-2">
                          <select
                            value={x.member}
                            onChange={(e) => handleActivityChange(a.id, 'member', e.target.value)}
                            className="w-48 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                          >
                            <option value="">未選択</option>
                            {people.map((p) => (
                              <option key={p} value={p}>
                                {formatMemberLabel(p, memberMaster)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono-num">
                          {tgt === null ? (
                            fallbackEstimateMh && x.member ? (
                              <span
                                title={`${issue || '入力値不正'}（見積MHで仮連携中）`}
                                className="inline-flex flex-col items-end text-[11px] font-medium text-amber-700"
                              >
                                <span className="font-bold">仮 {nf.format(a.total)}</span>
                                <span className="text-[10px]">単価未換算</span>
                              </span>
                            ) : (
                              <span title={issue} className="text-[11px] font-medium text-rose-700">
                                未計算（{issue || '入力値不正'}）
                              </span>
                            )
                          ) : (
                            <span className="font-bold text-slate-900">{nf.format(tgt)}</span>
                          )}
                        </td>
                        {costMaster ? (
                          <td className="px-2.5 py-2 text-right font-mono-num text-slate-700">
                            {memberRate === null ? '単価なし' : moneyFmt.format(a.total * memberRate)}
                          </td>
                        ) : null}
                        <td className="px-2.5 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              openModal({
                                kind: 'confirm',
                                title: 'Activity削除',
                                message: `「${a.project} / ${a.activity}」を削除しますか？`,
                                confirmLabel: '削除',
                                danger: true,
                                onConfirm: () =>
                                  onUpdateActivities(
                                    planActivities.filter((item) => item.id !== a.id),
                                    'Activity削除'
                                  ),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            削除
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={costMaster ? 10 : 9} className="px-4 py-8 text-center text-slate-400">
                      {activeActivities.length > 0
                        ? '現在のフィルター条件に該当するActivityはありません。'
                        : 'この月のActivityはありません。上の「登録月」ボタンからデータのある月を選択するか、「＋Activity追加」を押してください。'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Estimate MHを担当者へそのまま割り当てます。旧版の複数人割当は個別Activity行として保持します。
          </p>
        </section>

        {showLoadSidebar ? (
          <aside className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 shadow-xs self-start">
            <h2 className="text-sm font-bold text-slate-900">メンバー別負荷</h2>
            <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
              <div>
                <span className="block text-[11px] text-slate-500">全体</span>
                <strong className="font-mono-num text-sm text-slate-900">
                  {nf.format(planSummary.planned)} MH
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">割当</span>
                <strong className="font-mono-num text-sm text-slate-900">
                  {nf.format(planSummary.assigned)} MH
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">超過</span>
                <strong
                  className={`font-mono-num text-sm ${
                    planSummary.overCount ? 'text-rose-600' : 'text-slate-900'
                  }`}
                >
                  {planSummary.overCount}件
                </strong>
              </div>
            </div>

            {costMaster ? (
              <p className="mt-2 text-xs text-slate-600 font-mono-num">
                予定コスト合計（単価設定済みのみ）: {moneyFmt.format(planSummary.costSum)}
                {planSummary.costMissing.size
                  ? ` / 単価なし: ${[...planSummary.costMissing]
                      .map((m) => formatMemberLabel(m, memberMaster))
                      .join('、')}`
                  : ''}
              </p>
            ) : null}

            <div className="mt-3 max-h-[380px] overflow-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100 text-slate-600">
                    <th className="px-2.5 py-2 text-left font-semibold">メンバー</th>
                    <th className="px-2.5 py-2 text-right font-semibold">割当MH</th>
                    <th className="px-2.5 py-2 text-right font-semibold">判定</th>
                  </tr>
                </thead>
                <tbody>
                  {planSummary.loadEntries.length ? (
                    planSummary.loadEntries.map(([name, mh]) => {
                      const over = mh > planCapacity;
                      return (
                        <tr key={name} className="border-b border-slate-100">
                          <td className="px-2.5 py-2 text-slate-800">
                            {formatMemberLabel(name, memberMaster)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono-num font-semibold text-slate-900">
                            {nf.format(mh)}
                          </td>
                          <td
                            className={`px-2.5 py-2 text-right font-bold ${
                              over ? 'text-rose-600' : 'text-emerald-700'
                            }`}
                          >
                            {over ? '超過' : '範囲内'}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={3} className="px-3 py-5 text-center text-slate-400">
                        割当なし
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              選択中の割当合計を基準値（{planCapacity} MH）と比較します。
            </p>
          </aside>
        ) : null}
      </div>

      {/* 通常表示時のガントチャート＆日割り表 */}
      {!isWorkspaceExpanded ? ganttAndDailyContent : null}
    </div>
  );
}
