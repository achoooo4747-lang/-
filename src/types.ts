export type ActivityStatus = 'Open' | 'Ongoing' | 'HOLD' | 'Close';

export interface TargetRow {
  month: string;
  project: string;
  activity: string;
  member: string;
  mh: number;
  sourcePlanId?: number;
  estimateMh?: number;
  status?: ActivityStatus;
  start?: string;
  finish?: string;
  section?: string;
  unconverted?: boolean;
  issueNote?: string;
}

export interface MemberMasterEntry {
  manNo: string;
  name: string;
  section?: string;
}

export interface ActualRow {
  date: Date;
  day: string;
  month: string;
  member: string;
  manNo?: string;
  memberName?: string;
  project: string;
  mh: number;
  section: string;
  job: string;
}

export interface SerializedActualRow {
  day: string;
  month: string;
  member: string;
  manNo?: string;
  memberName?: string;
  project: string;
  mh: number;
  section: string;
  job: string;
}

export interface ActualBatch {
  name: string;
  first: string;
  last: string;
  hash?: string;
  rows: SerializedActualRow[];
}

export interface PlanAllocation {
  member: string;
  mh: number;
}

export interface PlanActivity {
  id: number;
  month: string;
  project: string;
  activity: string;
  status?: ActivityStatus;
  total: number;
  start: string;
  section: string;
  allocations: PlanAllocation[];
}

export type ContractType = '' | 'RB' | 'LS';

export interface CostRateEntry {
  member: string;
  rank: string;
  hourlyRate: number;
}

export interface RankRateEntry {
  rank: string;
  hourlyRate: number;
}

export interface MemberRankEntry {
  member: string;
  rank: string;
}

export interface CostData {
  version?: number;
  rates?: CostRateEntry[];
  rankRates?: RankRateEntry[];
  memberRanks?: MemberRankEntry[];
}

export interface PublicDataPayload {
  version: number;
  updatedAt?: string;
  targets: TargetRow[];
  actuals: SerializedActualRow[];
  members?: string[];
  memberMaster?: Record<string, MemberMasterEntry>;
  planning?: {
    activities: PlanActivity[];
    members: string[];
  };
  projectNames?: Record<string, string>;
  projectContracts?: Record<string, ContractType>;
  hiddenProjectMaster?: string[];
}

export type GroupMode = 'both' | 'projectMember' | 'member' | 'project';
export type WeeklyGroupMode = 'projectMember' | 'project' | 'member';
export type CostGroupMode = 'both' | 'project' | 'member';
export type AppTab = 'dashboard' | 'planning' | 'cost';

declare global {
  interface Window {
    PUBLIC_DATA?: PublicDataPayload;
    COST_DATA?: CostData;
  }
}
