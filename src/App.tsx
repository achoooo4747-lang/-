import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileCode2 } from 'lucide-react';
import { AppModal, type ModalConfig } from './components/ConfirmModal';
import { CostPanel } from './components/CostPanel';
import { DashboardPanel } from './components/DashboardPanel';
import { PlanningPanel } from './components/PlanningPanel';
import type {
  ActivityStatus,
  ActualBatch,
  ActualRow,
  AppTab,
  ContractType,
  CostData,
  GroupMode,
  MemberMasterEntry,
  PlanActivity,
  TargetRow,
  WeeklyGroupMode,
} from './types';
import {
  buildPublicPayload,
  DAILY_STORE_KEY,
  dateVal,
  decodeFile,
  DEFAULT_SECTION,
  downloadJS,
  effectiveActivityMonth,
  getDemoData,
  HIDDEN_PROJECTS_KEY,
  iso,
  MEMBER_MASTER_STORE_KEY,
  mergeTargetsWithPlanning,
  norm,
  normalizeActivityStatus,
  normalizePlanActivities,
  parseActualCsv,
  parseMemberListCsv,
  parseTargetCsv,
  periodKey,
  PLAN_STORE_KEY,
  rekeyWithMemberMaster,
  reportWeeks,
  resolveMemberKey,
  serializeBatchesForBackup,
  STORE_KEY,
} from './utils/mhLogic';

function loadInitialState() {
  const pub = window.PUBLIC_DATA;
  const hiddenSet = new Set<string>(
    Array.isArray(pub?.hiddenProjectMaster) ? pub.hiddenProjectMaster : []
  );
  try {
    const storedHidden = JSON.parse(localStorage.getItem(HIDDEN_PROJECTS_KEY) || '[]');
    if (Array.isArray(storedHidden)) {
      storedHidden.forEach((c) => hiddenSet.add(String(c)));
    }
  } catch {
    // ignore
  }

  let dailyOverrides: Record<string, number> = {};
  try {
    const d = JSON.parse(localStorage.getItem(DAILY_STORE_KEY) || '{}');
    if (d && typeof d === 'object') dailyOverrides = d;
  } catch {
    dailyOverrides = {};
  }

  const memberMaster: Record<string, MemberMasterEntry> = {};
  if (pub?.memberMaster && typeof pub.memberMaster === 'object') {
    for (const [k, v] of Object.entries(pub.memberMaster)) {
      if (v && (v.manNo || k) && v.name) {
        const manNo = norm(v.manNo || k);
        memberMaster[manNo] = {
          manNo,
          name: norm(v.name),
          section: norm(v.section),
        };
      }
    }
  }
  try {
    const storedMM = JSON.parse(localStorage.getItem(MEMBER_MASTER_STORE_KEY) || '{}');
    if (storedMM && typeof storedMM === 'object') {
      for (const [k, v] of Object.entries(storedMM as Record<string, MemberMasterEntry>)) {
        if (v && (v.manNo || k) && v.name) {
          const manNo = norm(v.manNo || k);
          memberMaster[manNo] = {
            manNo,
            name: norm(v.name),
            section: norm(v.section) || memberMaster[manNo]?.section || '',
          };
        }
      }
    }
  } catch {
    // ignore
  }

  // 1. Try PUBLIC_DATA
  if (pub && Array.isArray(pub.targets) && Array.isArray(pub.actuals)) {
    const rawTargets: TargetRow[] = pub.targets
      .filter((r) => r.month && r.project && r.member && Number.isFinite(+r.mh))
      .map((r) => ({ ...r, mh: +r.mh }));
    const rawActuals: ActualRow[] = pub.actuals
      .filter((r) => dateVal(r.day) && r.member && r.project && Number.isFinite(+r.mh))
      .map((r) => ({
        ...r,
        date: dateVal(r.day)!,
        month: r.day.slice(0, 7),
        mh: +r.mh,
      }));

    for (const r of rawActuals) {
      if (r.manNo && r.memberName) {
        const prev = memberMaster[r.manNo];
        memberMaster[r.manNo] = {
          manNo: r.manNo,
          name: r.memberName || prev?.name || '',
          section: r.section || prev?.section || '',
        };
      }
    }

    let rawPlanActivities: PlanActivity[] = [];
    let rawPlanMembers: string[] = [];
    if (pub.planning && Array.isArray(pub.planning.activities)) {
      const { normalized } = normalizePlanActivities(pub.planning.activities);
      rawPlanActivities = normalized;
      rawPlanMembers = Array.isArray(pub.planning.members) ? pub.planning.members : [];
    } else if (Array.isArray(pub.members)) {
      rawPlanMembers = pub.members;
    }

    const rekeyed = Object.keys(memberMaster).length
      ? rekeyWithMemberMaster({
          memberMaster,
          targets: rawTargets,
          actuals: rawActuals,
          batches: [],
          planActivities: rawPlanActivities,
          planMembers: rawPlanMembers,
          dailyOverrides,
        })
      : {
          targets: rawTargets,
          actuals: rawActuals,
          batches: [] as ActualBatch[],
          planActivities: rawPlanActivities,
          planMembers: rawPlanMembers,
          dailyOverrides,
        };

    const projectNames =
      pub.projectNames && typeof pub.projectNames === 'object' ? { ...pub.projectNames } : {};
    const projectContracts =
      pub.projectContracts && typeof pub.projectContracts === 'object'
        ? { ...pub.projectContracts }
        : {};

    const months = [
      ...new Set([
        ...rekeyed.targets.map((r) => r.month),
        ...rekeyed.actuals.map((r) => r.month),
        ...rekeyed.planActivities.map((a) => effectiveActivityMonth(a)).filter(Boolean),
      ]),
    ]
      .sort()
      .reverse();
    const secs = [
      ...new Set(
        [
          ...rekeyed.actuals.map((r) => r.section),
          ...Object.values(memberMaster).map((m) => m.section || ''),
        ].filter(Boolean)
      ),
    ];
    const planMonths = [
      ...new Set(rekeyed.planActivities.map((a) => effectiveActivityMonth(a)).filter(Boolean)),
    ]
      .sort()
      .reverse();

    return {
      targets: rekeyed.targets,
      actuals: rekeyed.actuals,
      batches: rekeyed.batches,
      files: { target: 'public_data.js', actual: 'public_data.js' },
      statusText: '共有public_data.jsを読み込みました',
      selectedMonth: months[0] || '',
      selectedSection: secs.includes(DEFAULT_SECTION) ? DEFAULT_SECTION : '',
      planActivities: rekeyed.planActivities,
      planMembers: rekeyed.planMembers,
      planMonth: planMonths[0] || months[0] || '2026-12',
      planCapacity: 160,
      projectNames,
      projectContracts,
      hiddenProjectMaster: hiddenSet,
      dailyOverrides: rekeyed.dailyOverrides,
      memberMaster,
    };
  }

  // 2. Try localStorage STORE_KEY
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && saved.version === 1 && Array.isArray(saved.targets) && Array.isArray(saved.batches)) {
      const rawTargets: TargetRow[] = saved.targets;
      const rawBatches: ActualBatch[] = saved.batches.slice(-1);
      const rawActuals: ActualRow[] = rawBatches.flatMap((b) =>
        b.rows
          .filter((r) => dateVal(r.day))
          .map((r) => ({ ...r, date: dateVal(r.day)! }))
      );

      let rawPlanActivities: PlanActivity[] = [];
      let rawPlanMembers: string[] = [];
      let projectContracts: Record<string, ContractType> = {};
      let planCapacity = 160;
      let planMonth = '2026-12';
      try {
        const ps = JSON.parse(localStorage.getItem(PLAN_STORE_KEY) || 'null');
        if (ps && Array.isArray(ps.activities)) {
          rawPlanActivities = normalizePlanActivities(ps.activities).normalized;
          rawPlanMembers = Array.isArray(ps.members) ? ps.members : [];
          projectContracts = ps.projectContracts || {};
          planCapacity = Number(ps.capacity) || 160;
          planMonth = ps.month || '2026-12';
        }
      } catch {
        // ignore
      }

      const rekeyed = Object.keys(memberMaster).length
        ? rekeyWithMemberMaster({
            memberMaster,
            targets: rawTargets,
            actuals: rawActuals,
            batches: rawBatches,
            planActivities: rawPlanActivities,
            planMembers: rawPlanMembers,
            dailyOverrides,
          })
        : {
            targets: rawTargets,
            actuals: rawActuals,
            batches: rawBatches,
            planActivities: rawPlanActivities,
            planMembers: rawPlanMembers,
            dailyOverrides,
          };

      const months = [
        ...new Set([...rekeyed.targets, ...rekeyed.actuals].map((r) => r.month)),
      ]
        .sort()
        .reverse();
      const secs = [
        ...new Set(
          [
            ...rekeyed.actuals.map((r) => r.section),
            ...Object.values(memberMaster).map((m) => m.section || ''),
          ].filter(Boolean)
        ),
      ];

      return {
        targets: rekeyed.targets,
        actuals: rekeyed.actuals,
        batches: rekeyed.batches,
        files: {
          target: saved.files?.target || '保存済み',
          actual: rekeyed.batches.length ? rekeyed.batches[0].name : '未登録',
        },
        statusText: 'ブラウザ保存データを復元しました',
        selectedMonth: months[0] || '',
        selectedSection: secs.includes(DEFAULT_SECTION) ? DEFAULT_SECTION : '',
        planActivities: rekeyed.planActivities,
        planMembers: rekeyed.planMembers,
        planMonth,
        planCapacity,
        projectNames: {} as Record<string, string>,
        projectContracts,
        hiddenProjectMaster: hiddenSet,
        dailyOverrides: rekeyed.dailyOverrides,
        memberMaster,
      };
    }
  } catch {
    // fallback to demo
  }

  // 3. Fallback demo
  const demo = getDemoData();
  const months = [...new Set([...demo.targets, ...demo.actuals].map((r) => r.month))]
    .sort()
    .reverse();
  return {
    targets: demo.targets,
    actuals: demo.actuals,
    batches: [] as ActualBatch[],
    files: { target: 'サンプル', actual: 'サンプル' },
    statusText: 'サンプル表示中（保存済みデータは削除していません）',
    selectedMonth: months[0] || '2026-12',
    selectedSection: DEFAULT_SECTION,
    planActivities: [] as PlanActivity[],
    planMembers: [] as string[],
    planMonth: '2026-12',
    planCapacity: 160,
    projectNames: {} as Record<string, string>,
    projectContracts: {} as Record<string, ContractType>,
    hiddenProjectMaster: hiddenSet,
    dailyOverrides,
    memberMaster,
  };
}

export default function App() {
  const [init] = useState(loadInitialState);

  const [tab, setTab] = useState<AppTab>('dashboard');
  const [targets, setTargets] = useState<TargetRow[]>(init.targets);
  const [actuals, setActuals] = useState<ActualRow[]>(init.actuals);
  const [batches, setBatches] = useState<ActualBatch[]>(init.batches);
  const [files, setFiles] = useState(init.files);
  const [statusMsg, setStatusMsg] = useState({ text: init.statusText, error: false });

  const [selectedMonth, setSelectedMonth] = useState(init.selectedMonth);
  const [selectedSection, setSelectedSection] = useState(init.selectedSection);
  const [selectedMember, setSelectedMember] = useState('');
  const [selectedProject, setSelectedProject] = useState('');
  const [groupMode, setGroupMode] = useState<GroupMode>('both');
  const [chosen, setChosen] = useState<{ member: string; project: string } | null>(null);

  const [weeklyPeriod, setWeeklyPeriod] = useState(() => {
    const wks = reportWeeks(init.actuals);
    return wks[0] ? iso(wks[0]) : '';
  });
  const [weeklyGroup, setWeeklyGroup] = useState<WeeklyGroupMode>('projectMember');

  const [planActivities, setPlanActivities] = useState<PlanActivity[]>(init.planActivities);
  const [planMembers, setPlanMembers] = useState<string[]>(init.planMembers);
  const [planMonth, setPlanMonth] = useState(init.planMonth);
  const [planCapacity, setPlanCapacity] = useState(init.planCapacity);

  const [memberMaster, setMemberMaster] = useState<Record<string, MemberMasterEntry>>(
    init.memberMaster
  );
  const [projectNames, setProjectNames] = useState<Record<string, string>>(init.projectNames);
  const [projectContracts, setProjectContracts] = useState<Record<string, ContractType>>(
    init.projectContracts
  );
  const [hiddenProjectMaster, setHiddenProjectMaster] = useState<Set<string>>(
    init.hiddenProjectMaster
  );
  const [dailyOverrides, setDailyOverrides] = useState<Record<string, number>>(init.dailyOverrides);

  const [autoSyncPlanning, setAutoSyncPlanning] = useState(true);
  const [fallbackEstimateMh, setFallbackEstimateMh] = useState(true);
  const [focusedPlanId, setFocusedPlanId] = useState<number | null>(null);

  const [dirtyReason, setDirtyReason] = useState<string | null>(null);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);
  const [exportingHtml, setExportingHtml] = useState(false);
  const [modal, setModal] = useState<ModalConfig | null>(null);

  const costData: CostData | null =
    window.COST_DATA && typeof window.COST_DATA === 'object' ? window.COST_DATA : null;
  const hasCostTab = Boolean(costData && Array.isArray(costData.rates));

  const effectiveTargets = useMemo(
    () =>
      mergeTargetsWithPlanning({
        csvTargets: targets,
        planActivities,
        projectContracts,
        costData,
        memberMaster,
        autoSync: autoSyncPlanning,
        fallbackToEstimate: fallbackEstimateMh,
      }),
    [targets, planActivities, projectContracts, costData, memberMaster, autoSyncPlanning, fallbackEstimateMh]
  );

  // Persist memberMaster
  useEffect(() => {
    try {
      localStorage.setItem(MEMBER_MASTER_STORE_KEY, JSON.stringify(memberMaster));
    } catch {
      // ignore storage errors
    }
  }, [memberMaster]);

  // Persist planning state
  useEffect(() => {
    try {
      const nextId = Math.max(1, ...planActivities.map((a) => a.id + 1));
      localStorage.setItem(
        PLAN_STORE_KEY,
        JSON.stringify({
          activities: planActivities,
          members: planMembers,
          nextId,
          projectContracts,
          capacity: planCapacity,
          month: planMonth,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [planActivities, planMembers, projectContracts, planCapacity, planMonth]);

  const markDirty = useCallback((reason: string) => {
    setDirtyReason(reason);
    setPublishNotice(null);
  }, []);

  const persistDashboard = useCallback(
    (nextTargets: TargetRow[], nextBatches: ActualBatch[], targetFileName: string) => {
      try {
        localStorage.setItem(
          STORE_KEY,
          JSON.stringify(serializeBatchesForBackup(nextTargets, nextBatches, targetFileName))
        );
      } catch (e) {
        setStatusMsg({
          text: `ブラウザ保存に失敗しました。バックアップを出力してください: ${
            e instanceof Error ? e.message : String(e)
          }`,
          error: true,
        });
      }
    },
    []
  );

  const applyMemberMasterAndRekey = useCallback(
    (
      nextMaster: Record<string, MemberMasterEntry>,
      baseTargets: TargetRow[],
      baseActuals: ActualRow[],
      baseBatches: ActualBatch[]
    ) => {
      const rekeyed = rekeyWithMemberMaster({
        memberMaster: nextMaster,
        targets: baseTargets,
        actuals: baseActuals,
        batches: baseBatches,
        planActivities,
        planMembers,
        dailyOverrides,
      });
      setMemberMaster(nextMaster);
      setTargets(rekeyed.targets);
      setActuals(rekeyed.actuals);
      setBatches(rekeyed.batches);
      setPlanActivities(rekeyed.planActivities);
      setPlanMembers(rekeyed.planMembers);
      setDailyOverrides(rekeyed.dailyOverrides);
      try {
        localStorage.setItem(DAILY_STORE_KEY, JSON.stringify(rekeyed.dailyOverrides));
      } catch {
        // ignore
      }
      if (selectedMember) {
        setSelectedMember(resolveMemberKey(selectedMember, nextMaster));
      }
      setChosen(null);
    },
    [planActivities, planMembers, dailyOverrides, selectedMember]
  );

  const handleUploadMemberListCsv = async (file: File) => {
    try {
      const text = await decodeFile(file);
      const entries = parseMemberListCsv(text);
      const nextMaster: Record<string, MemberMasterEntry> = { ...memberMaster };
      for (const e of entries) {
        const prev = nextMaster[e.manNo];
        nextMaster[e.manNo] = {
          manNo: e.manNo,
          name: e.name || prev?.name || '',
          section: e.section || prev?.section || '',
        };
      }
      applyMemberMasterAndRekey(nextMaster, targets, actuals, batches);
      markDirty(`メンバーList CSV ${file.name}（${entries.length}名）`);
      setStatusMsg({
        text: `メンバーList CSV（${file.name}）を登録しました（今回${entries.length}名 / 計${Object.keys(nextMaster).length}名、Man No.キーで統合済み）`,
        error: false,
      });
    } catch (e) {
      setStatusMsg({
        text: `${file.name}: ${e instanceof Error ? e.message : String(e)}`,
        error: true,
      });
    }
  };

  const handleUploadCsv = async (file: File, kind: 'target' | 'actual') => {
    try {
      const text = await decodeFile(file);
      if (kind === 'target') {
        const data = parseTargetCsv(text, memberMaster);
        if (!data.length) throw new Error('明細がありません。空のCSVは反映しません');
        const months = new Set(data.map((r) => r.month));
        const nextTargets = [...targets.filter((r) => !months.has(r.month)), ...data];
        setTargets(nextTargets);
        setFiles((prev) => ({ ...prev, target: file.name }));
        setChosen(null);
        markDirty(`目標CSV ${file.name} / ${[...months].join(', ')}を置換`);
        setStatusMsg({
          text: `${file.name} を月単位で統合しました（${data.length}件）`,
          error: false,
        });
      } else {
        const data = parseActualCsv(text, memberMaster);
        if (!data.length) throw new Error('明細がありません。空のCSVは反映しません');

        // Auto-discover Man No. + Name + Section pairs from Actual CSV
        const nextMaster: Record<string, MemberMasterEntry> = { ...memberMaster };
        let discovered = 0;
        for (const r of data) {
          if (r.manNo && r.memberName) {
            const prev = nextMaster[r.manNo];
            if (!prev || prev.name !== r.memberName || (r.section && prev.section !== r.section)) {
              discovered++;
            }
            nextMaster[r.manNo] = {
              manNo: r.manNo,
              name: r.memberName || prev?.name || '',
              section: r.section || prev?.section || '',
            };
          }
        }

        const keys = new Set(data.map(periodKey));
        const removed = actuals.filter((r) => keys.has(periodKey(r))).length;
        const retained = actuals.filter((r) => !keys.has(periodKey(r)));
        const nextActuals = [...retained, ...data];
        const first = iso(data.reduce((a, r) => (r.date < a ? r.date : a), data[0].date));
        const last = iso(data.reduce((a, r) => (r.date > a ? r.date : a), data[0].date));
        const nextBatches: ActualBatch[] = [
          {
            name: file.name,
            first,
            last,
            rows: data.map((r) => ({
              day: iso(r.date),
              month: r.month,
              member: r.member,
              ...(r.manNo ? { manNo: r.manNo } : {}),
              ...(r.memberName ? { memberName: r.memberName } : {}),
              project: r.project,
              job: r.job,
              section: r.section,
              mh: r.mh,
            })),
          },
        ];

        if (discovered > 0) {
          applyMemberMasterAndRekey(nextMaster, targets, nextActuals, nextBatches);
        } else {
          setActuals(nextActuals);
          setBatches(nextBatches);
          setChosen(null);
        }
        setFiles((prev) => ({ ...prev, actual: file.name }));
        const secs = [...new Set(nextActuals.map((r) => r.section).filter(Boolean))];
        if (secs.includes(DEFAULT_SECTION)) setSelectedSection(DEFAULT_SECTION);
        const wks = reportWeeks(nextActuals);
        if (wks[0]) setWeeklyPeriod(iso(wks[0]));
        markDirty(`実績CSV ${file.name} / ${keys.size}週区分を置換`);
        setStatusMsg({
          text: `${file.name} を統合（旧${removed}件を置換、新${data.length}件、他期間${retained.length}件を保持）`,
          error: false,
        });
      }
    } catch (e) {
      setStatusMsg({
        text: `${file.name}: ${e instanceof Error ? e.message : String(e)}`,
        error: true,
      });
    }
  };

  const handleDemo = () => {
    const demo = getDemoData();
    setTargets(demo.targets);
    setActuals(demo.actuals);
    setBatches([]);
    setFiles({ target: 'サンプル', actual: 'サンプル' });
    setChosen(null);
    setSelectedSection(DEFAULT_SECTION);
    setSelectedMonth('2026-12');
    const wks = reportWeeks(demo.actuals);
    if (wks[0]) setWeeklyPeriod(iso(wks[0]));
    setStatusMsg({
      text: 'サンプル表示中（保存済みデータは削除していません）',
      error: false,
    });
  };

  const handleDownloadBackup = () => {
    const payload = serializeBatchesForBackup(targets, batches, files.target);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `MH_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRestoreBackup = async (file: File) => {
    try {
      const obj = JSON.parse(await file.text());
      if (
        obj.version !== 1 ||
        !Array.isArray(obj.targets) ||
        !Array.isArray(obj.batches) ||
        obj.batches.some(
          (b: ActualBatch) =>
            !Array.isArray(b.rows) ||
            typeof b.name !== 'string' ||
            b.rows.some(
              (r) => !dateVal(r.day) || !r.member || !r.project || !Number.isFinite(r.mh) || r.mh < 0
            )
        )
      ) {
        throw new Error('対応していないバックアップ形式です');
      }

      setModal({
        kind: 'confirm',
        title: 'バックアップ復元',
        message: '現在の登録データをバックアップの内容に置き換えますか？',
        confirmLabel: '復元する',
        onConfirm: () => {
          const nextBatches: ActualBatch[] = obj.batches.slice(-1);
          const nextActuals: ActualRow[] = nextBatches.flatMap((b) =>
            b.rows.map((r) => ({ ...r, date: dateVal(r.day)! }))
          );
          setTargets(obj.targets);
          setBatches(nextBatches);
          setActuals(nextActuals);
          setFiles({
            target: obj.files?.target || '復元データ',
            actual: nextBatches.length ? nextBatches[0].name : '未登録',
          });
          setChosen(null);
          persistDashboard(obj.targets, nextBatches, obj.files?.target || '復元データ');
          setStatusMsg({ text: 'バックアップを復元しました', error: false });
        },
      });
    } catch (e) {
      setStatusMsg({
        text: `復元失敗: ${e instanceof Error ? e.message : String(e)}`,
        error: true,
      });
    }
  };

  const handleClearActuals = () => {
    setBatches([]);
    setActuals([]);
    setFiles((prev) => ({ ...prev, actual: '0ファイル' }));
    persistDashboard(targets, [], files.target);
    setStatusMsg({ text: '実績CSVをすべて削除しました', error: false });
  };

  const handlePublishPublicData = (sourceLabel?: string) => {
    const payload = buildPublicPayload({
      targets: effectiveTargets,
      actuals,
      planMembers,
      planActivities,
      memberMaster,
      projectNames,
      projectContracts,
      hiddenProjectMaster,
    });
    downloadJS('public_data.js', 'PUBLIC_DATA', payload);
    setPublishNotice(
      `public_data.jsをダウンロードしました${sourceLabel ? `（${sourceLabel}）` : ''}。共有フォルダの同名ファイルを上書きしてください。`
    );
  };

  const handleDownloadHtmlTxt = async () => {
    if (exportingHtml) return;
    setExportingHtml(true);
    try {
      const payload = buildPublicPayload({
        targets: effectiveTargets,
        actuals,
        planMembers,
        planActivities,
        memberMaster,
        projectNames,
        projectContracts,
        hiddenProjectMaster,
      });
      const safeJson = JSON.stringify(payload).replace(/<\/script/gi, '<\\/script');
      const dataBlock = `/*__PUBLIC_DATA_START__*/window.PUBLIC_DATA=${safeJson};/*__PUBLIC_DATA_END__*/`;

      let htmlOut = '';
      const inlineCss = document.getElementById('standalone-app-css')?.textContent;
      const inlineJs = document.getElementById('standalone-app-js')?.textContent;
      if (inlineCss && inlineJs) {
        const clone = document.documentElement.cloneNode(true) as HTMLElement;
        const rootEl = clone.querySelector('#root');
        if (rootEl) rootEl.innerHTML = '';
        const dataScript = clone.querySelector('#standalone-public-data');
        if (dataScript) dataScript.textContent = dataBlock;
        htmlOut = `<!doctype html>\n${clone.outerHTML}`;
      } else {
        const res = await fetch('/Project_MH_standalone.txt', { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const tpl = await res.text();
        htmlOut = tpl.replace(
          /\/\*__PUBLIC_DATA_START__\*\/[\s\S]*?\/\*__PUBLIC_DATA_END__\*\//,
          () => dataBlock
        );
      }

      const blob = new Blob([htmlOut], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Project_MH_standalone.txt';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPublishNotice(
        'HTMLを .txt 形式でダウンロードしました（拡張子を .html に変更すると単体で動作します）'
      );
    } catch (e) {
      setStatusMsg({
        text: `HTML (.txt) 出力に失敗しました: ${e instanceof Error ? e.message : String(e)}`,
        error: true,
      });
    } finally {
      setExportingHtml(false);
    }
  };

  const handleNavigateToPlanningActivity = (planId: number) => {
    const act = planActivities.find((a) => a.id === planId);
    if (act) {
      setPlanMonth(effectiveActivityMonth(act) || '__ALL__');
    }
    setFocusedPlanId(planId);
    setTab('planning');
  };

  const handleQuickUpdatePlanActivity = (
    planId: number,
    patch: { total?: number; start?: string; member?: string; status?: ActivityStatus }
  ) => {
    setPlanActivities((prev) =>
      prev.map((a) => {
        if (a.id !== planId) return a;
        const cur = a.allocations[0] || { member: '', mh: a.total };
        const nextTotal = patch.total !== undefined ? patch.total : a.total;
        const nextMember = patch.member !== undefined ? patch.member : cur.member;
        const nextStart = patch.start !== undefined ? patch.start : a.start;
        const nextStatus =
          patch.status !== undefined ? normalizeActivityStatus(patch.status) : a.status;
        return {
          ...a,
          total: nextTotal,
          start: nextStart,
          status: nextStatus,
          allocations: [{ member: nextMember, mh: nextTotal }],
        };
      })
    );
    markDirty('目標Activity内訳からPlanning更新');
  };

  const handleAddPlanFromDashboard = (month: string, project?: string, member?: string) => {
    const nextId = Math.max(1, ...planActivities.map((a) => a.id + 1));
    const targetMonth = month || '2026-12';
    setPlanActivities((prev) => [
      ...prev,
      {
        id: nextId,
        month: targetMonth,
        project: project || '',
        activity: '',
        status: 'Open',
        total: 0,
        start: `${targetMonth}-01`,
        section: selectedSection || '',
        allocations: [{ member: member || '', mh: 0 }],
      },
    ]);
    setPlanMonth(targetMonth);
    setFocusedPlanId(nextId);
    setTab('planning');
    markDirty('予実画面からActivity追加');
  };

  const handleSendCsvTargetToPlanning = (row: TargetRow) => {
    const nextId = Math.max(1, ...planActivities.map((a) => a.id + 1));
    setPlanActivities((prev) => [
      ...prev,
      {
        id: nextId,
        month: row.month,
        project: row.project,
        activity: row.activity,
        status: 'Open',
        total: row.mh,
        start: `${row.month}-01`,
        section: selectedSection || '',
        allocations: [{ member: row.member, mh: row.mh }],
      },
    ]);
    setPlanMonth(row.month);
    setFocusedPlanId(nextId);
    setTab('planning');
    markDirty('CSV目標をPlanningへ連携');
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-[#f3f6fb] text-[#17263d]">
      {/* コンパクトなフル幅スティッキーヘッダー */}
      <header className="sticky top-0 z-30 w-full border-b border-slate-800/40 bg-[#142b4c] px-4 py-2.5 text-white shadow-xs lg:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-baseline gap-3">
              <h1 className="text-lg font-bold tracking-tight text-white">Project MH 予実管理</h1>
              <span className="hidden text-xs text-blue-100/80 xl:inline">
                Project Totalで予実比較 · Activityは目標内訳 · 実績は日次明細から集計
              </span>
            </div>

            <nav aria-label="画面切替" className="flex items-center gap-1.5">
              <button
                type="button"
                aria-selected={tab === 'dashboard'}
                onClick={() => setTab('dashboard')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  tab === 'dashboard'
                    ? 'bg-white text-[#142b4c] shadow-xs'
                    : 'bg-white/10 text-blue-100 hover:bg-white/20'
                }`}
              >
                予実ダッシュボード
              </button>
              <button
                type="button"
                aria-selected={tab === 'planning'}
                onClick={() => setTab('planning')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  tab === 'planning'
                    ? 'bg-white text-[#142b4c] shadow-xs'
                    : 'bg-white/10 text-blue-100 hover:bg-white/20'
                }`}
              >
                アサイン計画（Planning）
              </button>
              {hasCostTab ? (
                <button
                  type="button"
                  aria-selected={tab === 'cost'}
                  onClick={() => setTab('cost')}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    tab === 'cost'
                      ? 'bg-white text-[#142b4c] shadow-xs'
                      : 'bg-white/10 text-blue-100 hover:bg-white/20'
                  }`}
                >
                  コストサマリー
                </button>
              ) : null}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              role="status"
              aria-live="polite"
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                dirtyReason
                  ? 'bg-amber-400/20 text-amber-100'
                  : 'bg-emerald-400/20 text-emerald-100'
              }`}
            >
              {publishNotice
                ? publishNotice
                : dirtyReason
                  ? `未公開の編集: ${dirtyReason}`
                  : '共有データを表示中（自動サーバー保存なし）'}
            </span>
            <button
              type="button"
              onClick={() => handlePublishPublicData()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f71d4] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#3a80eb]"
            >
              <Download className="h-3.5 w-3.5" />
              最新 public_data.js をダウンロード
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadHtmlTxt()}
              disabled={exportingHtml}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-60"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              {exportingHtml ? 'HTML生成中...' : 'HTML (.txt) をダウンロード'}
            </button>
          </div>
        </div>
      </header>

      {/* フル幅メインワークスペース */}
      <main className="w-full flex-1 px-3 py-4 sm:px-4 lg:px-6">
        {tab === 'dashboard' ? (
          <DashboardPanel
            targets={effectiveTargets}
            actuals={actuals}
            batches={batches}
            files={files}
            statusMsg={statusMsg}
            selectedMonth={selectedMonth}
            setSelectedMonth={setSelectedMonth}
            selectedSection={selectedSection}
            setSelectedSection={setSelectedSection}
            selectedMember={selectedMember}
            setSelectedMember={setSelectedMember}
            selectedProject={selectedProject}
            setSelectedProject={setSelectedProject}
            groupMode={groupMode}
            setGroupMode={setGroupMode}
            chosen={chosen}
            setChosen={setChosen}
            weeklyPeriod={weeklyPeriod}
            setWeeklyPeriod={setWeeklyPeriod}
            weeklyGroup={weeklyGroup}
            setWeeklyGroup={setWeeklyGroup}
            planActivities={planActivities}
            autoSyncPlanning={autoSyncPlanning}
            setAutoSyncPlanning={setAutoSyncPlanning}
            fallbackEstimateMh={fallbackEstimateMh}
            setFallbackEstimateMh={setFallbackEstimateMh}
            projectNames={projectNames}
            projectContracts={projectContracts}
            hiddenProjectMaster={hiddenProjectMaster}
            memberMaster={memberMaster}
            onUploadCsv={handleUploadCsv}
            onUploadMemberListCsv={handleUploadMemberListCsv}
            onDemo={handleDemo}
            onDownloadBackup={handleDownloadBackup}
            onRestoreBackup={handleRestoreBackup}
            onClearActuals={handleClearActuals}
            onUpdateProjectName={(code, name) => {
              setProjectNames((prev) => ({ ...prev, [code]: name.trim() }));
              markDirty('Project通称編集');
            }}
            onClearProjectName={(code) => {
              setProjectNames((prev) => {
                const next = { ...prev };
                delete next[code];
                return next;
              });
              markDirty('Project通称削除');
            }}
            onUpdateProjectContract={(code, contract) => {
              setProjectContracts((prev) => ({ ...prev, [code]: contract }));
              markDirty('契約形態更新');
            }}
            onDeleteProjectMaster={(code) => {
              setHiddenProjectMaster((prev) => {
                const next = new Set(prev);
                next.add(code);
                try {
                  localStorage.setItem(HIDDEN_PROJECTS_KEY, JSON.stringify([...next]));
                } catch {
                  // ignore
                }
                return next;
              });
              setProjectNames((prev) => {
                const next = { ...prev };
                delete next[code];
                return next;
              });
              setProjectContracts((prev) => {
                const next = { ...prev };
                delete next[code];
                return next;
              });
              markDirty('Projectマスター削除');
            }}
            onAddProjectMaster={(code) => {
              setHiddenProjectMaster((prev) => {
                const next = new Set(prev);
                next.delete(code);
                try {
                  localStorage.setItem(HIDDEN_PROJECTS_KEY, JSON.stringify([...next]));
                } catch {
                  // ignore
                }
                return next;
              });
              setProjectNames((prev) => (code in prev ? prev : { ...prev, [code]: '' }));
              markDirty('Projectマスター追加');
            }}
            onNavigateToPlanningActivity={handleNavigateToPlanningActivity}
            onQuickUpdatePlanActivity={handleQuickUpdatePlanActivity}
            onAddPlanFromDashboard={handleAddPlanFromDashboard}
            onSendCsvTargetToPlanning={handleSendCsvTargetToPlanning}
            onPublishPublicData={handlePublishPublicData}
            openModal={setModal}
          />
        ) : tab === 'planning' ? (
          <PlanningPanel
            targets={effectiveTargets}
            actuals={actuals}
            planActivities={planActivities}
            planMembers={planMembers}
            memberMaster={memberMaster}
            planMonth={planMonth}
            setPlanMonth={setPlanMonth}
            planCapacity={planCapacity}
            setPlanCapacity={setPlanCapacity}
            autoSyncPlanning={autoSyncPlanning}
            setAutoSyncPlanning={setAutoSyncPlanning}
            fallbackEstimateMh={fallbackEstimateMh}
            focusedPlanId={focusedPlanId}
            clearFocusedPlanId={() => setFocusedPlanId(null)}
            onGoDashboard={() => setTab('dashboard')}
            projectNames={projectNames}
            projectContracts={projectContracts}
            costData={costData}
            dailyOverrides={dailyOverrides}
            onUploadMemberListCsv={handleUploadMemberListCsv}
            onUpdateActivities={(next, reason) => {
              setPlanActivities(next);
              if (reason) markDirty(reason);
            }}
            onAddActivity={(month) => {
              const nextId = Math.max(1, ...planActivities.map((a) => a.id + 1));
              setPlanActivities((prev) => [
                ...prev,
                {
                  id: nextId,
                  month,
                  project: '',
                  activity: '',
                  status: 'Open',
                  total: 0,
                  start: '',
                  section: '',
                  allocations: [{ member: '', mh: 0 }],
                },
              ]);
              setFocusedPlanId(nextId);
              markDirty('Planning行追加');
            }}
            onAddMember={(name, manNo, section) => {
              const cleanManNo = norm(manNo);
              const cleanName = norm(name);
              const cleanSec = norm(section);
              if (cleanManNo && cleanName) {
                const nextMaster: Record<string, MemberMasterEntry> = {
                  ...memberMaster,
                  [cleanManNo]: {
                    manNo: cleanManNo,
                    name: cleanName,
                    section: cleanSec || memberMaster[cleanManNo]?.section || '',
                  },
                };
                applyMemberMasterAndRekey(nextMaster, targets, actuals, batches);
                setPlanMembers((prev) => (prev.includes(cleanManNo) ? prev : [...prev, cleanManNo]));
                markDirty(`メンバー追加 (${cleanManNo} ${cleanName})`);
              } else {
                const key = resolveMemberKey(cleanName, memberMaster);
                setPlanMembers((prev) => (prev.includes(key) ? prev : [...prev, key]));
                markDirty('メンバー追加');
              }
            }}
            onApplyToDashboard={(month, rows, label) => {
              setTargets((prev) => [...prev.filter((r) => r.month !== month), ...rows]);
              setFiles((prev) => ({ ...prev, target: label }));
              setChosen(null);
              setSelectedMonth(month);
              markDirty(`Planning ${month}の目標反映`);
              setTab('dashboard');
            }}
            onPublishPublicData={handlePublishPublicData}
            onUpdateDailyOverride={(key, val) => {
              setDailyOverrides((prev) => {
                const next = { ...prev, [key]: val };
                try {
                  localStorage.setItem(DAILY_STORE_KEY, JSON.stringify(next));
                } catch {
                  // ignore
                }
                return next;
              });
            }}
            onClearDailyMonthOverrides={(month) => {
              setDailyOverrides((prev) => {
                const next = { ...prev };
                for (const k of Object.keys(next)) {
                  try {
                    if (JSON.parse(k)[0] === month) delete next[k];
                  } catch {
                    // ignore
                  }
                }
                try {
                  localStorage.setItem(DAILY_STORE_KEY, JSON.stringify(next));
                } catch {
                  // ignore
                }
                return next;
              });
            }}
            openModal={setModal}
          />
        ) : (
          <CostPanel
            targets={effectiveTargets}
            actuals={actuals}
            costData={costData}
            projectNames={projectNames}
            memberMaster={memberMaster}
          />
        )}
      </main>

      <AppModal modal={modal} onClose={() => setModal(null)} />
    </div>
  );
}
