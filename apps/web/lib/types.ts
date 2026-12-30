/** Formas das respostas da API usadas nas páginas (espelham apps/api/src/routes/employees.ts). */

export interface Department {
  id: string;
  name: string;
  costCenter: string;
}

export interface EmployeeRow {
  id: string;
  number: string;
  name: string;
  jobTitle: string;
  status: 'active' | 'suspended' | 'terminated';
  managerId: string | null;
  province?: string | null;
  nif?: string | null;
  department: string | null;
  contract: { type: string; startDate: string; endDate: string | null; baseMinor: number } | null;
  alerts: string[];
}

export interface Contract {
  id: string;
  type: 'indefinite' | 'fixed_term' | 'internship';
  startDate: string;
  endDate: string | null;
  termJustification: string | null;
  baseMinor: number;
  mealMinor: number;
  transportMinor: number;
  terminatedAt: string | null;
  terminationReason: string | null;
}

export interface Compensation {
  id: string;
  effectiveDate: string;
  baseMinor: number;
  /** AOA ou USD (salário base indexado ao dólar; baseMinor = referência em Kz). */
  salaryCurrency?: 'AOA' | 'USD';
  baseForeignMinor?: number | null;
  mealMinor: number;
  transportMinor: number;
  reason: string;
  previousBaseMinor?: number | null;
  changeBps?: number | null;
}

export interface IdDocument {
  id: string;
  type: string;
  number: string;
  issueDate: string | null;
  expiryDate: string | null;
  issuer: string | null;
  notes: string | null;
}

export interface PersonRef {
  id: string;
  name: string;
  jobTitle: string;
  number?: string;
}

export interface Profile {
  id: string;
  number: string;
  dataMinimizedAt?: string | null;
  name: string;
  jobTitle: string;
  status: 'active' | 'suspended' | 'terminated';
  gender: 'F' | 'M' | null;
  birthDate: string | null;
  nationality: string | null;
  maritalStatus: string | null;
  biNumber: string | null;
  nif: string | null;
  inssNumber: string | null;
  iban: string | null;
  bank: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  province: string | null;
  municipality?: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  vacationCarryOver: number;
  incomeTaxExempt?: boolean;
  departmentId: string | null;
  managerId: string | null;
  department: Department | null;
  manager: PersonRef | null;
  reports: PersonRef[];
  account: { email: string; role: string } | null;
  contract: Contract | null;
  contracts: Contract[];
  compensation: { current: Compensation | null; upcoming: Compensation[]; history: Compensation[] };
  documents: IdDocument[];
  alerts: string[];
}

export interface HistoryEntry {
  id: string;
  action: 'create' | 'update' | 'delete';
  entity: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: string;
  actorName: string;
}

export interface OrgNode {
  id: string;
  name: string;
  jobTitle: string;
  number: string;
  department: string | null;
  reports: OrgNode[];
}

export const CONTRACT_LABEL: Record<string, string> = {
  indefinite: 'Indeterminado',
  fixed_term: 'A termo',
  internship: 'Estágio',
};
export const STATUS_LABEL: Record<string, string> = { active: 'Activo', suspended: 'Suspenso', terminated: 'Cessado' };
export const DOC_LABEL: Record<string, string> = {
  bi: 'Bilhete de Identidade',
  passport: 'Passaporte',
  residence_card: 'Cartão de Residente',
  work_visa: 'Visto de Trabalho',
  driving_licence: 'Carta de Condução',
  professional_card: 'Carteira Profissional',
  other: 'Outro',
};
export const PROVINCES = [
  'Bengo',
  'Benguela',
  'Bié',
  'Cabinda',
  'Cuando',
  'Cuanza Norte',
  'Cuanza Sul',
  'Cubango',
  'Cunene',
  'Huambo',
  'Huíla',
  'Icolo e Bengo',
  'Luanda',
  'Lunda Norte',
  'Lunda Sul',
  'Malanje',
  'Moxico',
  'Moxico Leste',
  'Namibe',
  'Uíge',
  'Zaire',
];
export const CAN_EDIT = ['owner', 'hr_admin'];
export const ROLE_LABEL: Record<string, string> = {
  owner: 'Proprietário',
  hr_admin: 'Administração de RH',
  payroll: 'Processamento salarial',
  finance: 'Finanças',
  manager: 'Chefia',
  employee: 'Colaborador',
};

export type AbsenceStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export interface AbsenceRow {
  id: string;
  fileCount?: number;
  canAttach?: boolean;
  employeeId: string;
  type: string;
  startDate: string;
  endDate: string;
  workingDays: number;
  reason: string | null;
  status: AbsenceStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  requesterName: string | null;
  employee: { id: string; name: string; number: string; department: string | null };
  canDecide: boolean;
  canCancel: boolean;
}
export interface BalanceRow {
  employee: { id: string; name: string; number: string; department: string | null };
  hireDate: string | null;
  eligibleFrom: string | null;
  year: number;
  entitlement: number;
  carriedOver: number;
  taken: number;
  pending: number;
  available: number;
}
export const ABSENCE_STATUS_LABEL: Record<AbsenceStatus, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  rejected: 'Recusada',
  cancelled: 'Cancelada',
};

export interface DayRow {
  date: string;
  kind: 'workday' | 'rest' | 'holiday' | 'absence' | 'inactive';
  holiday?: string;
  absence?: string;
  workedMinutes: number;
  expectedMinutes: number;
  overtimeMinutes: number;
  flags: string[];
}
/** Localização gravada numa marcação (ver core/geofence.ts). */
export interface PunchLocation {
  status: 'ok' | 'outside' | 'unavailable' | 'no_workplace';
  method: 'gps' | 'kiosk' | 'none';
  lat?: number;
  lng?: number;
  accuracy?: number;
  workplaceId: string | null;
  workplaceName: string | null;
  distance: number | null;
  mode: 'record' | 'alert' | 'block';
  capturedAt: string;
  device?: string;
  country?: string;
  signals?: ('shared_device' | 'foreign_network')[];
}
/** Excepção de localização para a lista da chefia. */
export interface LocationIssueRow {
  id: string;
  employee: { id: string; name: string; number: string };
  workDate: string;
  clockIn: string;
  clockOut: string | null;
  clockInLocation: PunchLocation | null;
  clockOutLocation: PunchLocation | null;
}
export interface EntryRow {
  id: string;
  workDate: string;
  in: string;
  out: string | null;
  source: 'web' | 'manual' | 'offline';
  note: string | null;
  offlineOut?: boolean;
  clockInLocation?: PunchLocation | null;
  clockOutLocation?: PunchLocation | null;
  locationIssue?: boolean;
}
export interface MonthTotals {
  period: string;
  workedMinutes: number;
  expectedMinutes: number;
  overtimeMinutes: number;
  restOrHolidayOvertimeMinutes: number;
  openDays: number;
  noRecordDays: number;
}
export interface Approval {
  approvedOvertimeMinutes: number;
  overtimeMinutes: number;
  note: string | null;
  approvedAt: string;
  approvedByName: string | null;
}
export interface Sheet {
  employee: { id: string; name: string; number: string; jobTitle: string };
  summary: MonthTotals & { days: DayRow[] };
  entries: EntryRow[];
  approval: Approval | null;
  schedule?: { id: string; name: string; description: string; anchor: string | null } | null;
  /** Escala de turnos publicada: data → «M 06:00–14:00» ou «Folga». */
  shifts?: Record<string, string>;
  canEdit: boolean;
  canApprove: boolean;
  canReopen: boolean;
}
export interface OverviewRow extends MonthTotals {
  employee: { id: string; name: string; number: string; department: string | null };
  locationIssues?: number;
  approval: Approval | null;
  canApprove: boolean;
}

export interface PayrollLineRow {
  id: string;
  employeeId: string;
  overtimeHours: string;
  absenceDays: number;
  grossMinor: number;
  inssEmployeeMinor: number;
  irtMinor: number;
  netMinor: number;
  inssEmployerMinor: number;
  irtBracket: number;
  breakdown: { code: string; name: string; kind: 'earning' | 'deduction' | 'employer'; amountMinor: number }[];
  calculationHash: string;
  employee: { id: string; name: string; number: string; department: string | null; hasIban: boolean };
}
export interface PayrollRunDetail {
  id: string;
  period: string;
  status: 'draft' | 'closed';
  packVersion: string;
  preparedBy: string | null;
  preparedByName: string | null;
  closedByName: string | null;
  closedAt: string | null;
  warnings: { employeeId?: string; message: string }[];
  subsidyOverrides: Record<string, { holiday?: boolean; christmas?: boolean }>;
  /** Câmbio USD→Kz do dia do processamento (salários indexados). */
  fxRate?: string | null;
  fxDate?: string | null;
  fxSource?: string | null;
  lines: PayrollLineRow[];
}
export interface PayrollBatchPerson {
  id: string;
  name: string;
  number: string;
  department: string | null;
  jobTitle: string;
  baseMinor: number;
  mealMinor: number;
  transportMinor: number;
  salaryCurrency: string;
  baseForeignMinor: number | null;
  startDate: string;
  endDate: string | null;
}
export interface PayrollVariableRow {
  code?: string | null;
  note?: string | null;
  terminationId?: string | null;
  advanceId?: string | null;
  id: string;
  employeeId: string;
  kind: 'bonus' | 'other_earning' | 'advance' | 'other_deduction';
  label: string;
  amountMinor: number;
  inInss: boolean;
  inIrt: boolean;
  employee: { id: string; name: string; number: string };
}
export interface JournalRow {
  id: string;
  reference: string;
  date: string;
  description: string;
  lines: { account: string; description: string; costCenter: string | null; debitMinor: number; creditMinor: number }[];
}
export interface Payslip {
  leave?: { type: string; label: string; startDate: string; endDate: string; workingDays: number }[];
  absenceDays?: number;
  overtimeHours?: number;
  termination?: {
    reasonLabel: string;
    hireDate: string | null;
    noticeDate: string | null;
    effectiveDate: string;
    seniority: string | null;
  } | null;
  id: string;
  period: string;
  status: 'draft' | 'closed';
  packVersion: string;
  closedAt: string | null;
  company: { name: string; nif: string; inssNumber: string | null; address: string | null };
  employee: {
    name: string;
    number: string;
    jobTitle: string;
    department: string | null;
    nif: string | null;
    inssNumber: string | null;
    iban: string | null;
    bank: string | null;
  };
  lines: PayrollLineRow['breakdown'];
  grossMinor: number;
  inssEmployeeMinor: number;
  irtMinor: number;
  netMinor: number;
  inssEmployerMinor: number;
  irtBracket: number;
  hash: string;
}
export const VARIABLE_LABEL: Record<string, string> = {
  bonus: 'Prémio',
  other_earning: 'Outro abono',
  advance: 'Adiantamento',
  other_deduction: 'Outro desconto',
};
export const PAYROLL_ROLES = ['owner', 'payroll', 'finance', 'hr_admin'];
