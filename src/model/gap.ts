// What a source's latest loads left out, in the app's own names for it.

/**
 * The FHIR types a provider's tool reads, each by the name of where the app
 * shows it, or a plain one where it shows nowhere.
 */
const TYPES: Record<string, string[]> = {
  Account: ['bills'],
  AllergyIntolerance: ['allergies'],
  Appointment: ['appointments'],
  Binary: ['files'],
  CarePlan: ['care plans'],
  CareTeam: ['care team members'],
  ChargeItem: ['bills'],
  Claim: ['claims'],
  Communication: ['messages'],
  Composition: ['documents'],
  Condition: ['conditions'],
  Coverage: ['coverage'],
  Device: ['devices'],
  DiagnosticReport: ['reports'],
  DocumentReference: ['documents'],
  Encounter: ['visits'],
  EpisodeOfCare: ['treatment cycles'],
  ExplanationOfBenefit: ['claims'],
  FamilyMemberHistory: ['family history'],
  Goal: ['goals'],
  ImagingStudy: ['imaging'],
  Immunization: ['vaccines'],
  Invoice: ['bills'],
  List: ['lists'],
  Location: ['practices'],
  Media: ['files'],
  Medication: ['medicines'],
  MedicationAdministration: ['medicines'],
  MedicationDispense: ['medicines'],
  MedicationRequest: ['medicines'],
  MedicationStatement: ['medicines'],
  NutritionOrder: ['diet orders'],
  // The app lists both under Results; a search of one category names its own below.
  Observation: ['test results', 'vital signs'],
  Organization: ['practices'],
  Patient: ['personal details'],
  PaymentReconciliation: ['payments'],
  Practitioner: ['doctors'],
  PractitionerRole: ['doctors'],
  Procedure: ['procedures'],
  Provenance: ['notes of who recorded what'],
  Questionnaire: ['questionnaires'],
  QuestionnaireResponse: ['questionnaires'],
  RelatedPerson: ['contacts'],
  ServiceRequest: ['orders'],
  Specimen: ['specimens'],
};

/** `Observation?category=…` by its category; another one is a test result. */
const CATEGORIES: Record<string, string> = {
  'vital-signs': 'vital signs',
  'social-history': 'social history',
  sdoh: 'social history',
  survey: 'questionnaires',
};

/** A portal's own name for a read, where its tool names that and no FHIR type (salve, artemis, fertemr, icanotes). */
const PORTALS: Record<string, string> = {
  'appointment/getPatientAppointments': 'appointments',
  conversations: 'messages',
  GetConversationMessages: 'messages',
  GetConversations: 'messages',
  GetDocuments: 'documents',
  GetFiles: 'files',
  GetForm: 'questionnaires',
  GetForms: 'questionnaires',
  GetVideoCalls: 'visits',
  'message/getMyMessage': 'messages',
  'patient/getDocumentContent': 'files',
  'patient/getPatientCurrentCycle': 'treatment cycles',
  'patient/getPatientDocuments': 'documents',
  'patient/getPatientMedicationInstructions': 'medicines',
  'patient/listPatientCycles': 'treatment cycles',
  'patient/listPatientInHouseEmbryoInventory': 'specimens',
  'patient/listPatientOutsideEmbryoInventory': 'specimens',
  'patient/listPatientSpermInventory': 'specimens',
  PatientCCD: 'documents',
  'PPCalendar/List': 'appointments',
  'PPEmbryology/List': 'test results',
  'PPFiles/List': 'documents',
  'PPHP/Instance': 'questionnaires',
  'PPHP/ListInstances': 'questionnaires',
  'PPLab/List': 'test results',
  'PPMessaging/List': 'messages',
  'PPVisits/List': 'visits',
};

/** The app's names for one entry of `gap.what`; none for one it does not know. */
export function leftOutNames(what: string): string[] {
  const [head = '', query = ''] = what.split('?');
  if (head === 'Observation' && query) {
    const params = new URLSearchParams(query);
    if (params.has('data-type')) return ['watch data'];
    const category = params.get('category');
    if (category) return [CATEGORIES[category] ?? 'test results'];
  }
  if (Object.hasOwn(TYPES, head)) return TYPES[head]!;
  return Object.hasOwn(PORTALS, head) ? [PORTALS[head]!] : [];
}

/** What was left out, in words: "allergies, files and vital signs", each once, and "other records" last for what has no name here. */
export function leftOutWords(what: string[]): string {
  const names = what.map((w) => leftOutNames(String(w)));
  const kinds = [...new Set(names.flat())];
  if (names.some((n) => n.length === 0)) kinds.push(kinds.length ? 'other records' : 'records');
  if (kinds.length === 0) return 'records';
  return kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]!}` : kinds[0]!;
}
