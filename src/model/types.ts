// The records folder's files, as medrec writes them (medrec-cli
// docs/data-contract.md). Only the fields the app reads are typed; every
// object keeps the rest, which no screen shows.

import type { Unsure } from './aboutAnother';
import type { MedrecBills } from './bills';
import type { ChangeEntry, ChangeMonth } from './changes';
import type { MedrecMedicine } from './medicines';
import type { Wearables } from './wearables';
import type { CodeNames } from './codeNames';
import type { ProviderLabels } from './providerLabels';
import type { Standings } from './standing';
import type { MedrecEvents } from './events';
import type { Privacy } from './private';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export const HOUSEHOLD_SCHEMA = 'medrec-household/v1';
export const INDEX_SCHEMA = 'medrec-index/v1';
export const TEXT_SCHEMA = 'medrec-text/v1';
export const STATUS_SCHEMA = 'medrec-status/v1';
export const ATTEMPT_SCHEMA = 'medrec-attempt/v1';
export const REQUEST_SCHEMA = 'medrec-request/v1';

/** The newest `household.json` layout this app reads. A larger one is refused. */
export const HOUSEHOLD_FORMAT = 1;
/** The newest `_status/status.json` layout this app reads. */
export const STATUS_FORMAT = 1;

export interface Household {
  schema: string;
  format: number;
  folder_id: string;
  rev: number;
  created_at?: string;
  people: Person[];
  organizations: Organization[];
  sources: Source[];
}

export interface Person {
  id: string;
  name: string;
  /** What the screens call them: the first name, unless another person shares it (`model/people.ts`). */
  short?: string;
  folder: string;
  birth_date?: string;
  adult?: boolean;
  guardians?: string[];
  aliases?: string[];
  links?: { huishouden_health_person?: string; baby_profile?: string };
}

export interface Organization {
  id: string;
  name: string;
  aliases?: string[];
  fhir_base?: string;
}

export interface Source {
  id: string;
  kind: string;
  person: string;
  cli?: string;
  organization?: string;
  organization_name?: string;
  fhir_base?: string;
  patient_id?: string;
  patient_label?: string;
  last_pull?: string;
}

export interface Code {
  system?: string;
  code?: string;
  display?: string;
}

export interface Provenance {
  source: {
    kind: string;
    cli?: string;
    cli_version?: string;
    organization_id?: string;
    fhir_base?: string;
  };
  method: string;
  source_resource?: { type: string; id: string; version_id?: string; last_updated?: string };
  fetched_at?: string;
  filed_at: string;
  raw_path?: string;
  classified_by?: string;
  derived_from?: { document_id: string; rule_id: string };
  filed_by: string;
  [extra: string]: Json | undefined;
}

export interface Amount {
  amount: string;
  currency: string;
}

export interface Statement {
  statement_date?: string;
  amount_due?: Amount;
  /** Where medrec took `amount_due` from when no label gives it (0.9.13 and later): `only_amount`, an invoice's only amount. Any value says it was inferred. */
  amount_due_from?: unknown;
  due_date?: string;
  account?: string;
  /** The number the paper gives to call. */
  phone?: string;
  /** A receipt's. */
  amount_paid?: Amount;
  paid_on?: string;
}

/** What one source says of a record or a paper that some source says is entered in error, or of a condition, allergy or medicine (medrec 0.9.9 and later). */
export interface SourceWord {
  raw_path?: string;
  status?: string;
  verification?: string;
  /** When a paper's was last read. */
  read?: string;
}

export interface MedDocument {
  id: string;
  path: string;
  sha256: string;
  md5: string;
  size: number;
  media_type: string;
  pages?: number;
  original_name?: string;
  title?: string;
  doc_type?: string;
  loinc?: string;
  date?: string;
  organization?: string;
  filed_at: string;
  origin?: { kind: string; name?: string; action: string };
  text?: { chars: number; engines?: string[]; ocr_pages?: number; note?: string };
  statement?: Statement;
  same_statement_as?: string;
  near_duplicates?: { document: string; similarity: number }[];
  provenance: Provenance;
  /** Where else the same bytes came from. */
  also_from?: Provenance[];
  words?: SourceWord[];
}

export type RecordKind =
  | 'encounter'
  | 'result'
  | 'report'
  | 'condition'
  | 'medication'
  | 'allergy'
  | 'immunization'
  | 'procedure'
  | 'coverage'
  | 'claim';

export interface MedRecord {
  id: string;
  kind: RecordKind | string;
  key: string;
  date?: string;
  code?: Code;
  display: string;
  status?: string;
  fields: JsonObject;
  /** What the sources say of the providers the fields name (medrec 0.9.6 and later): `{field, npi, state, city}` each. */
  providers?: Json;
  documents: string[];
  provenance: Provenance[];
  words?: SourceWord[];
  /** What each source's panel or report lists, by its raw file (medrec 0.9.10 and later): told only whether it lists anything. */
  lists?: Json;
  /** The raw path of the provenance whose resource the status and fields are of. */
  fields_from?: string;
  /** medrec says it stands, whatever its status (src/model/inError.ts). */
  stands?: true;
  /** On one a shared screen goes by, without its private part: the whole record, and how much is left out (src/model/parts.ts). */
  without?: { whole: MedRecord; says?: string };
}

export interface ImagingSeries {
  uid: string;
  number?: number;
  modality?: string;
  description?: string;
  instances: Record<string, string>;
}

export interface ImagingStudy {
  id: string;
  study_uid: string;
  path: string;
  date?: string;
  modalities: string[];
  body_part?: string;
  description?: string;
  facility?: string;
  accession?: string;
  referring?: string;
  series: ImagingSeries[];
  instances: number;
  size: number;
  report?: string;
  /** It had a report, which is entered in error (src/model/inError.ts). */
  reportInError?: true;
  filed_at: string;
  provenance: Provenance[];
}

export interface ImportRun {
  id: string;
  source_dir: string;
  cli: string;
  cli_version: string;
  organization: string;
  patient_id: string;
  pulled_at: string;
  imported_at: string;
  counts: Record<string, number>;
  skipped?: JsonObject[];
  records_added: number;
  records_updated: number;
  records_unchanged: number;
  records_older?: number;
  resources_written: number;
  resources_unchanged: number;
  documents_added: number;
}

/** What a vaccine from a claim is called, and the claim's words as printed where they are not that (src/model/claimVaccines.ts). */
export interface VaccineName {
  title: string;
  printed?: string;
}

/** A vaccine only a claim tells of, as medrec lists it, with its name. */
export interface ClaimVaccine extends MedRecord {
  named: VaccineName;
}

export interface PersonIndex {
  schema: string;
  person: string;
  rev: number;
  documents: MedDocument[];
  records: MedRecord[];
  studies: ImagingStudy[];
  imports: ImportRun[];
  /** What medrec says is entered in error, which the lists above do not have (src/model/inError.ts); absent where it does not say. */
  inError?: { records: MedRecord[]; documents: MedDocument[]; /** The first papers of statements a copy stands for. */ carried?: ReadonlySet<string> };
  /** How many of the chart's items are about somebody else, and not here (src/model/aboutAnother.ts). */
  about?: number;
  /** Why there may be others here. */
  aboutUnsure?: Unsure;
  /** medrec's events for this index (views/<person id>/events.json), when the store found them written from it. */
  events?: MedrecEvents;
  /** Which of these items are private (src/model/private.ts), as the store read it: while it is missing, all are held back from shared screens. */
  privacy?: Privacy;
  /** The names of these conditions' and claim diagnoses' codes (src/model/codeNames.ts), when the store found them written from this index. */
  codeNames?: CodeNames;
  /** The vaccines claims tell of (src/model/claimVaccines.ts), when the store found every immunization view written from this index. */
  claimVaccines?: ClaimVaccine[];
  /** Why they are not known, in medrec's terms, for Technical details: absent where they are, or where medrec writes none. */
  claimVaccinesUnread?: string;
  /** Why they are named by their claims' words alone, CDC's table of vaccine codes not being read, for Technical details. */
  vaccineNamesUnread?: string;
  /** The labels of the providers these items print (src/model/providerLabels.ts), when the store found them written from this index. */
  providerLabels?: ProviderLabels;
  /** What is current by every source's word (src/model/standing.ts), when the store found it written from this index: without it, a record's own status says. */
  standing?: Standings;
  /** What medrec says of these bills (src/model/bills.ts), when the store found it written from this index: without it, the receipts say what is paid. */
  bills?: MedrecBills;
  /** What medrec says changed, newest first, from the newest two months it lists (src/model/changes.ts, 0.9.19 and later). */
  changes?: ChangeEntry[];
  /** The months medrec lists changes for, newest first. */
  changeMonths?: ChangeMonth[];
  /** The months whose entries are in `changes`. */
  changesRead?: Set<string>;
  /** medrec could not read this person's history on the Mac (`unreadable` in changes.json): it lists no months, and Updates leaves them out. */
  changesUnreadable?: true;
  /** Why medrec's history of this person is not read here: behind, arriving, or not readable. Updates says so. */
  changesUnread?: string;
  /** Months listed but not read, with why: Updates says so where the month is asked for. */
  changeMonthsUnread?: Map<string, string>;
  /** What medrec says of these medicines (src/model/medicines.ts, 0.9.18 and later), when the store found it written from this index: without it, the records alone say. */
  medicines?: MedrecMedicine[];
  /** Why medicines.json was not read, for the medicine pages. */
  medicinesUnread?: string;
  /** Their watch's or band's data (src/model/wearables.ts, medrec 0.9.23 and later), when the store found it written from this index. */
  wearables?: Wearables;
  /** Why wearables.json was not read, for Trends. */
  wearablesUnread?: string;
}

export interface PersonText {
  schema: string;
  person: string;
  texts: Record<string, string>;
  /** Of the text.json this was read as. */
  md5?: string;
}

// ---- _status/ (medrec-status/v1), written only by `medrec refresh` ----

/** medrec's reading of the provider's `auth status`. A person is needed when `needs_person` is set. */
export type SignInState = 'ok' | 'expiring' | 'expired' | 'signed_out' | 'not_needed' | 'unknown';

export type AttemptOutcome =
  | 'running'
  | 'ok'
  /** Records were filed, and the site did not answer for others (medrec 0.9.25 and later). */
  | 'partial'
  | 'failed'
  | 'needs_person'
  | 'skipped_interval'
  | 'skipped_paused';

export interface ErrorInfo {
  code?: string;
  message?: string;
  remedy?: string;
  /**
   * The provider tool's own words, when its sign-in ended (medrec 0.7.0 and
   * later). `message` and `remedy` are then medrec's, and the remedy runs
   * `medrec refresh sign-in`; these words name the tool's own sign-in.
   * medrec writes it on every such error, an empty string when the provider
   * said nothing. Its absence alone does not make an error the tool's: see
   * `isMedrecOwnError`.
   */
  provider_message?: string;
}

export interface ImportCounts {
  records_added?: number;
  records_updated?: number;
  records_unchanged?: number;
  records_older?: number;
  resources_written?: number;
  resources_unchanged?: number;
  documents_added?: number;
  documents_duplicate?: number;
  documents_unchanged?: number;
  documents_same_statement?: number;
  [extra: string]: number | undefined;
}

export interface Attempt {
  attempt: string;
  started_at: string;
  finished_at?: string | null;
  trigger: 'schedule' | 'request' | 'manual' | string;
  requests?: string[];
  outcome: AttemptOutcome | string;
  exit_code?: number | null;
  error?: ErrorInfo | null;
  import?: string | null;
}

export interface SourceStatus {
  source: string;
  person: string;
  cli?: string;
  organization?: string;
  auto: boolean;
  /** `failed` attempts in a row since the last `ok`; medrec backs off after each. */
  failures?: number;
  paused?: { reason: 'consent' | 'user' | string; note?: string; since?: string } | null;
  min_interval_secs?: number;
  next_run_at?: string | null;
  sign_in?: {
    state: SignInState | string;
    expires_at?: string | null;
    checked_at?: string;
    /**
     * `false`: a member-site session that ends within hours and nothing
     * renews, so the source loads only soon after someone signs in.
     * Missing: unknown, read as renewing.
     */
    renews?: boolean | null;
    /** About how long a fresh sign-in lasts, where known. */
    lasts_secs?: number | null;
    needs_person?: { reason: 'sign_in' | 'keychain' | string; since?: string; command: string } | null;
  };
  last_attempt?: Attempt | null;
  last_success?: {
    attempt: string;
    finished_at: string;
    import?: string;
    counts?: ImportCounts;
    withheld_types?: string[];
  } | null;
  /** What the latest loads left out because the site did not answer for it (medrec 0.9.25 and later); gone with the next `ok`. */
  gap?: Gap | null;
}

export interface Gap {
  /** When the first load of them started. */
  since: string;
  /** `partial` loads in a row. */
  attempts: number;
  /** How many reads the latest one left out. */
  skipped: number;
  /** FHIR types, or searches of one (`Observation?category=laboratory`): never an id. */
  what: string[];
}

export interface RefreshStatus {
  schema: string;
  format: number;
  updated_at: string;
  refresher: {
    medrec_version?: string;
    /** The one machine that refreshes this folder (`h_…`). */
    machine?: string;
    last_pass_at?: string;
    next_pass_at?: string;
    pass_every_secs: number;
    heartbeat_every_secs: number;
  };
  sources: SourceStatus[];
}

export interface AttemptLine extends Attempt {
  schema: string;
  source: string;
  person: string;
  cli?: string;
  organization?: string;
  counts?: ImportCounts;
}

// ---- _requests/ (medrec-request/v1): the only files the app writes ----

export type RequestScope = { all: true } | { person: string } | { source: string };

/** What every request carries. */
export interface RequestHead {
  schema: string;
  id: string;
  requested_at: string;
  requested_by: { email?: string; name?: string };
  app: { name: string; version: string };
  handled?: Handled;
}

export interface RefreshRequest extends RequestHead {
  scope: RequestScope;
}

/** "Mark paid": the household paid a bill some amount on a day (medrec 0.9.1 and later). */
export interface PaidMark {
  person: string;
  document: string;
  /** `YYYY-MM-DD`. */
  on: string;
  /** In US dollars when it is a string. */
  amount: string | Amount;
}

/** Drops one of the household's payments, by its id in bills.json (medrec 0.9.7 and later). */
export interface UnpaidMark {
  person: string;
  payment: string;
}

/** A request about a payment: `paid` or `unpaid`, never both. */
export interface MarkRequest extends RequestHead {
  paid?: PaidMark;
  unpaid?: UnpaidMark;
}

export interface PendingMark {
  file: string;
  request: MarkRequest;
  /** Whether the app may remove it: it made it, and the Mac has not answered. */
  cancellable: boolean;
  /** The Mac has recorded it, and the records do not show it yet. */
  taken?: boolean;
  /** It was taken back, and the Mac, which had read it before, recorded it. */
  late?: boolean;
}

/** A request medrec refused: it keeps only what it can show safely. */
export interface RefusedRequest {
  schema: string;
  id: string | null;
  /** The file's size, and its SHA-256 (null for one medrec did not read). */
  received?: { bytes?: number; sha256?: string | null };
  handled: Handled;
}

export interface Handled {
    picked_up_at?: string;
    finished_at?: string;
    outcome: 'ok' | 'partial' | 'needs_person' | 'failed' | 'skipped' | 'invalid' | string;
    sources?: { source: string; outcome: string; attempt?: string | null; next_allowed_at?: string }[];
    message?: string;
    by?: string;
}
