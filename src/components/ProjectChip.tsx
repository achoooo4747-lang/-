import type { ContractType } from '../types';
import { projectColors } from '../utils/mhLogic';

interface ProjectChipProps {
  code: string;
  projectNames: Record<string, string>;
  contract?: ContractType;
  showContract?: boolean;
  className?: string;
}

export function ProjectChip({
  code,
  projectNames,
  contract,
  showContract = false,
  className = '',
}: ProjectChipProps) {
  const colors = projectColors(code);
  const name = projectNames[code] || '';

  if (!colors) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 whitespace-nowrap ${className}`}
      >
        {code}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold text-slate-900 whitespace-nowrap ${className}`}
      style={{
        backgroundColor: colors.chip,
        borderColor: colors.color,
      }}
    >
      <span
        className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
        style={{ backgroundColor: colors.color }}
        aria-hidden="true"
      />
      <span>{code}</span>
      {name ? (
        <>
          <span className="text-slate-500/70 font-normal">/</span>
          <span className="font-semibold text-slate-800">{name}</span>
        </>
      ) : null}
      {showContract && contract ? (
        <span className="ml-1 rounded bg-white/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
          {contract}
        </span>
      ) : null}
    </span>
  );
}
