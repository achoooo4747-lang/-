import { useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type {
  ActualRow,
  CostData,
  CostGroupMode,
  MemberMasterEntry,
  MemberRankEntry,
  RankRateEntry,
  TargetRow,
} from '../types';
import {
  csvParse,
  decodeFile,
  downloadJS,
  formatMemberLabel,
  moneyFmt,
  nf,
  norm,
  parseNumber,
  rateFor,
} from '../utils/mhLogic';

interface CostPanelProps {
  targets: TargetRow[];
  actuals: ActualRow[];
  costData: CostData | null;
  projectNames: Record<string, string>;
  memberMaster: Record<string, MemberMasterEntry>;
}

export function CostPanel({
  targets,
  actuals,
  costData,
  projectNames,
  memberMaster,
}: CostPanelProps) {
  const months = useMemo(
    () => [...new Set([...targets, ...actuals].map((r) => r.month))].sort().reverse(),
    [targets, actuals]
  );

  const [costMonth, setCostMonth] = useState(() => months[0] || '');
  const [costGroup, setCostGroup] = useState<CostGroupMode>('both');
  const [costStatus, setCostStatus] = useState('');
  const [rankRates, setRankRates] = useState<RankRateEntry[]>(() =>
    costData && Array.isArray(costData.rankRates) ? costData.rankRates : []
  );
  const [memberRanks, setMemberRanks] = useState<MemberRankEntry[]>(() =>
    costData && Array.isArray(costData.memberRanks) ? costData.memberRanks : []
  );

  const rankRateInputRef = useRef<HTMLInputElement>(null);
  const memberRankInputRef = useRef<HTMLInputElement>(null);
  const costCsvInputRef = useRef<HTMLInputElement>(null);

  const activeMonth = months.includes(costMonth) ? costMonth : months[0] || '';
  const costMaster = costData && Array.isArray(costData.rates) ? costData.rates : null;

  const summary = useMemo(() => {
    if (!costMaster) {
      return { rows: [], t: 0, a: 0, missing: [] as string[] };
    }
    const items = new Map<
      string,
      { project: string; member: string; target: number; actual: number }
    >();
    const missing = new Set<string>();

    const add = (r: { month: string; member: string; project: string; mh: number }, kind: 'target' | 'actual') => {
      if (r.month !== activeMonth) return;
      const rate = rateFor(r.member, costData, memberMaster);
      if (rate === null) {
        missing.add(r.member);
        return;
      }
      const key = JSON.stringify(
        costGroup === 'project'
          ? [r.project, 'すべて']
          : costGroup === 'member'
            ? ['すべて', r.member]
            : [r.project, r.member]
      );
      if (!items.has(key)) {
        items.set(key, {
          project: costGroup === 'member' ? 'すべて' : r.project,
          member: costGroup === 'project' ? 'すべて' : r.member,
          target: 0,
          actual: 0,
        });
      }
      items.get(key)![kind] += r.mh * rate;
    };

    targets.forEach((r) => add(r, 'target'));
    actuals.forEach((r) => add(r, 'actual'));

    const rows = [...items.values()].sort(
      (a, b) => a.project.localeCompare(b.project, 'ja') || a.member.localeCompare(b.member, 'ja')
    );
    const t = rows.reduce((v, r) => v + r.target, 0);
    const a = rows.reduce((v, r) => v + r.actual, 0);
    return { rows, t, a, missing: [...missing] };
  }, [costMaster, costData, memberMaster, targets, actuals, activeMonth, costGroup]);

  const projectDisplay = (id: string) => {
    const name = projectNames[id] || '';
    return id + (name ? ` / ${name}` : '');
  };

  const parseRankCsv = (text: string, columns: string[]) => {
    const raw = csvParse(text);
    const h = raw.findIndex((r) => columns.every((c) => r.map(norm).includes(c)));
    if (h < 0) throw new Error('必要列: ' + columns.join(', '));
    const heads = raw[h].map(norm);
    const idx = columns.map((c) => heads.indexOf(c));
    return raw.slice(h + 1).map((r, i) => {
      const vals = idx.map((j) => norm(r[j]));
      if (vals.some((v) => !v)) throw new Error(`${i + h + 2}行目に空欄があります`);
      return vals;
    });
  };

  const handleRankMasterExport = async () => {
    try {
      const rankFile = rankRateInputRef.current?.files?.[0];
      const memberFile = memberRankInputRef.current?.files?.[0];
      let nextRankRates = rankRates;
      let nextMemberRanks = memberRanks;

      if (rankFile) {
        const rows = parseRankCsv(await decodeFile(rankFile), ['ランク', '設計単価(円/MH)']);
        const map = new Map<string, number>();
        for (const [rank, raw] of rows) {
          const n = parseNumber(raw);
          if (n === null) throw new Error(`${rank} の単価が不正`);
          if (map.has(rank) && map.get(rank) !== n) throw new Error(`${rank} の単価が不一致`);
          map.set(rank, n);
        }
        nextRankRates = [...map].map(([rank, hourlyRate]) => ({ rank, hourlyRate }));
        setRankRates(nextRankRates);
      }

      if (memberFile) {
        const rows = parseRankCsv(await decodeFile(memberFile), ['メンバー', 'ランク']);
        nextMemberRanks = rows.map(([member, rank]) => ({ member, rank }));
        setMemberRanks(nextMemberRanks);
      }

      if (!nextRankRates.length) throw new Error('ランク単価CSVを読み込んでください');
      downloadJS('cost_data.js', 'COST_DATA', {
        version: 2,
        rankRates: nextRankRates,
        memberRanks: nextMemberRanks,
        rates: costMaster || [],
      });
      setCostStatus(
        `ランク単価 ${nextRankRates.length}件、メンバー対応 ${nextMemberRanks.length}件を出力しました。`
      );
    } catch (e) {
      setCostStatus(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCostExport = async () => {
    const f = costCsvInputRef.current?.files?.[0];
    if (!f) {
      setCostStatus('単価CSVを選択してください');
      return;
    }
    try {
      const raw = csvParse(await decodeFile(f));
      const cols = ['メンバー', 'ランク', '時間単価'];
      const h = raw.findIndex((r) => cols.every((c) => r.map(norm).includes(c)));
      if (h < 0) throw new Error('必要列: ' + cols.join(', '));
      const heads = raw[h].map(norm);
      const idx = cols.map((c) => heads.indexOf(c));
      const rates = [];
      for (let i = h + 1; i < raw.length; i++) {
        const v = idx.map((j) => norm(raw[i][j]));
        const n = parseNumber(v[2]);
        if (!v[0] || n === null) throw new Error(`${i + 1}行目が不正`);
        rates.push({ member: v[0], rank: v[1], hourlyRate: n });
      }
      downloadJS('cost_data.js', 'COST_DATA', {
        version: 2,
        rates,
        rankRates,
        memberRanks,
      });
      setCostStatus(
        `${rates.length}件の単価を出力しました。restrictedフォルダに保存してください。`
      );
    } catch (e) {
      setCostStatus(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <h2 className="text-base font-bold text-slate-900">限定コストサマリー</h2>
        <p className="mt-1 text-xs text-slate-500">
          計画コスト＝目標MH×単価、実績コスト＝実績MH×単価。ランク単価とメンバー→ランクの対応が必要です。未設定者は合計から除外し、画面に警告します。
        </p>

        <div className="mt-3 flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            対象月
            <select
              value={activeMonth}
              onChange={(e) => setCostMonth(e.target.value)}
              className="min-w-[140px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            集計
            <select
              value={costGroup}
              onChange={(e) => setCostGroup(e.target.value as CostGroupMode)}
              className="min-w-[180px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            >
              <option value="both">Project × メンバー</option>
              <option value="project">Project別</option>
              <option value="member">メンバー別</option>
            </select>
          </label>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs text-slate-500">計画コスト</span>
            <strong className="mt-1 block text-xl font-bold text-slate-900 font-mono-num">
              {moneyFmt.format(summary.t)}
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs text-slate-500">実績コスト</span>
            <strong className="mt-1 block text-xl font-bold text-slate-900 font-mono-num">
              {moneyFmt.format(summary.a)}
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs text-slate-500">残予算</span>
            <strong className="mt-1 block text-xl font-bold text-slate-900 font-mono-num">
              {moneyFmt.format(summary.t - summary.a)}
            </strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="block text-xs text-slate-500">コスト消化率</span>
            <strong className="mt-1 block text-xl font-bold text-slate-900 font-mono-num">
              {summary.t ? `${nf.format((summary.a / summary.t) * 100)}%` : '—'}
            </strong>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600">
                <th className="px-3 py-2 text-left">Project</th>
                <th className="px-3 py-2 text-left">メンバー</th>
                <th className="px-3 py-2 text-right">計画コスト</th>
                <th className="px-3 py-2 text-right">実績コスト</th>
                <th className="px-3 py-2 text-right">残予算</th>
                <th className="px-3 py-2 text-right">消化率</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.length ? (
                summary.rows.map((r, i) => (
                  <tr key={i} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 text-left font-medium text-slate-800">
                      {projectDisplay(r.project)}
                    </td>
                    <td className="px-3 py-2 text-left text-slate-700">
                      {formatMemberLabel(r.member, memberMaster)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num">
                      {moneyFmt.format(r.target)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num">
                      {moneyFmt.format(r.actual)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num">
                      {moneyFmt.format(r.target - r.actual)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num">
                      {r.target ? `${nf.format((100 * r.actual) / r.target)}%` : '—'}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    該当データなし
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2.5 text-xs text-slate-600">
          {summary.missing.length
            ? `単価未設定のため金額集計から除外: ${summary.missing
                .map((m) => formatMemberLabel(m, memberMaster))
                .join('、')}`
            : '全員の単価が設定されています。'}
        </p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <h2 className="text-base font-bold text-slate-900">単価マスタ更新（管理者）</h2>
        <p className="mt-1 text-xs text-slate-500">
          CSV列：メンバー,ランク,時間単価。円/MH。新しいcost_data.jsをダウンロードしてrestrictedフォルダへ配置してください。
        </p>

        <div className="mt-3 flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            ランク単価CSV（ランク,設計単価(円/MH)）
            <input ref={rankRateInputRef} type="file" accept=".csv" className="text-xs" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            メンバーランクCSV（メンバー,ランク）
            <input ref={memberRankInputRef} type="file" accept=".csv" className="text-xs" />
          </label>
          <button
            type="button"
            onClick={() => void handleRankMasterExport()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Download className="h-3.5 w-3.5" />
            ランクマスターでcost_data.js出力
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
          <input ref={costCsvInputRef} type="file" accept=".csv,text/csv" className="text-xs" />
          <button
            type="button"
            onClick={() => void handleCostExport()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Download className="h-3.5 w-3.5" />
            cost_data.jsを生成
          </button>
        </div>
        {costStatus ? <p className="mt-2 text-xs text-emerald-700">{costStatus}</p> : null}
      </section>
    </div>
  );
}
