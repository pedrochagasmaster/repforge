// Strict domain types and discriminated unions for the program generation, compiler,
// engine, and entry-adapter pipeline.

type GenerationGoal = "hypertrophy" | "strength" | "hybrid";
type ExperienceLevel = "beginner" | "intermediate" | "advanced";
type PeriodizationPattern = "static" | "linear" | "reverse_linear" | "undulating";
type TemplateRoleType = "primary" | "secondary" | "accessory";
type ExecutionMode = "bilateral" | "unilateral";
type RepClass =
  | "first_push_lower"
  | "first_pull"
  | "secondary_push_lower"
  | "secondary_pull"
  | "assistance";
type ProgramRole =
  | "hypertrophyPrimaryCompound"
  | "hypertrophySecondaryCompound"
  | "hypertrophyAccessory"
  | "strengthPrimaryCompound"
  | "strengthSecondaryCompound"
  | "strengthAccessory"
  | "manual";

type EnginePolicyIssue = {
  path: string;
  code: string;
  message: string;
};

type EnginePolicyFieldRule = {
  min: number;
  max: number;
  integer: boolean;
  nullable?: boolean;
  unit: string;
  dependency?: string;
};

type EnginePolicyField = EnginePolicyFieldRule & {
  path: string;
  label: string;
  default: number | null;
};

type EnginePolicy = {
  kind: "taurifer-engine-policy";
  schemaVersion: 1;
  volume: {
    setsByType: Record<TemplateRoleType, number>;
    beginnerSetReduction: number;
  };
  allocation: {
    budgetMinutesByCeiling: Record<number, number>;
    compoundFraction: { strength: number; other: number };
  };
  prescription: {
    staticRepCenters: Record<GenerationGoal, Record<RepClass, number>>;
    periodizedRepCenters: Record<GenerationGoal, Record<RepClass, number[]>>;
    baseRirByClass: Record<RepClass, number>;
    rirAdjustmentsBySetCount: Record<number, number[]>;
    beginnerRirBonus: number;
    restSeconds: { compound: number | null; accessory: number | null };
  };
  periodization: {
    indices: Record<string, number[]>;
  };
  deload: {
    setRetention: number;
    repRetention: number;
    rirBonus: number;
  };
  timeModel: {
    perExerciseOverheadSeconds: number;
    isolationFixedSeconds: number;
    compoundFixedSeconds: number;
    secondsPerSet: number;
    coreRestSeconds: number;
    isolationRestSeconds: number;
    upperRestSeconds: number;
    lowerRestSeconds: number;
  };
};

type EnginePolicyResult =
  | { ok: true; value: EnginePolicy; isDefault: boolean }
  | { ok: false; issues: EnginePolicyIssue[] };

type EnginePolicyMetadata = {
  kind: "taurifer-engine-policy-metadata";
  schemaVersion: 1;
  engineVersion: string;
  repClasses: readonly RepClass[];
  fields: readonly EnginePolicyField[];
};

interface EnginePolicyApi {
  readonly GOALS: readonly GenerationGoal[];
  normalizeEnginePolicy(input?: unknown): EnginePolicyResult;
  getDefaultEnginePolicy(): EnginePolicy;
  getEnginePolicyMetadata(): EnginePolicyMetadata;
  periodizationPosition(pattern: string, week: number, regularWeeks: number): number;
}

interface GenerationIdentityApi {
  canonicalJSON(value: unknown): string;
  laxCanonicalJson(value: unknown): string;
  catalogIdentity(catalog: RawCatalogSnapshot): string;
  generationIdentity(request: Record<string, unknown>, catalog: RawCatalogSnapshot, generatorVersion: string): string;
  prepareCatalog(catalog: RawCatalogSnapshot, options?: { verifiedIdentity?: string }): RawCatalogSnapshot;
  digestCanonical(value: unknown): string;
  createIdAllocator(namespace: string, options?: { digest?: (text: string) => string }): (path: string) => string;
}

type CatalogUuidEntry = Record<string, any> & {
  type?: string;
  name?: string;
  category?: string;
  pluralOf?: string;
  equipment?: string[];
};

type CatalogExercise = Record<string, any> & {
  id: string;
  name?: string;
  movementPattern?: string[];
  regionTrained?: string;
  exerciseType?: string;
  primaryJointAction?: string[];
  exclusionGroupings?: string[];
  primaryFeatureMuscle?: string[];
  secondaryFeatureMuscle?: string[];
  resistanceEquipmentGroupIds?: string[];
  supportEquipmentGroupIds?: string[];
  preconditions?: string[];
  laterality?: string[];
  exerciseMetrics?: string[];
  bodyweight?: number | null;
};

type RawCatalogSnapshot = {
  exercises: CatalogExercise[];
  uuidIndex: Record<string, CatalogUuidEntry>;
  generatedAt?: string;
};

type DescribedExercise = {
  readonly id: string;
  readonly raw: CatalogExercise;
  readonly patterns: readonly string[];
  readonly patternMuscles: readonly (string | null)[];
  readonly region: string | null;
  readonly effectiveRegion: string | null;
  readonly exerciseType: string | null;
  readonly primaryJointActions: readonly string[];
  readonly exclusionGroupings: readonly string[];
};

type CandidateSpec =
  | { type: "accessory"; muscle: string; pattern?: undefined; isFirstOfType?: undefined }
  | { type: "primary" | "secondary"; pattern: string; isFirstOfType: boolean; muscle?: undefined };

type SelectedTemplate = {
  exercise: DescribedExercise;
  numSets: number;
  type: TemplateRoleType;
  accessoryMuscle: string | null;
  restSecondsBySet?: (number | null)[];
};

interface CandidateSelector {
  choose(spec: CandidateSpec, selected: SelectedTemplate[]): DescribedExercise | null;
  eligibleForRole(exerciseId: string, type: TemplateRoleType): boolean;
  readonly eligibleExerciseIds: readonly string[];
  muscleId(name: string): string | undefined;
  readonly priorities: readonly string[];
  readonly depriorities: readonly string[];
}

interface GenerationCandidatesApi {
  create(catalog: RawCatalogSnapshot, request: Record<string, any>, hardAllowed: (exercise: CatalogExercise) => boolean): CandidateSelector;
  describeExercise(raw: CatalogExercise): DescribedExercise;
}

type SplitDayRule = {
  readonly name: string;
  readonly primary: readonly string[];
  readonly secondary: readonly string[];
  readonly extra: readonly string[];
};

type SplitVariant = {
  readonly upperFraction: number;
  readonly days: readonly SplitDayRule[];
};

type SplitDefinition = {
  readonly id: string;
  readonly daysPerWeek: readonly number[];
  readonly variants: Record<number, SplitVariant>;
};

type LayoutDiagnosticRecord = {
  template: SelectedTemplate;
  lineage: string;
  baseSetCount: number;
  initialDayIndex?: number;
};

type AllocationTuple = [number, number, number, number];
type RegionAllocation = { compound: AllocationTuple; isolation: AllocationTuple };
type LayoutAllocations = { upper: RegionAllocation; lower: RegionAllocation };

type LayoutDays = {
  days: Array<{ name: string; templates: SelectedTemplate[] }>;
  weeklySlots: Array<number | null>;
  budgetMinutes: number;
  allocations: LayoutAllocations;
  estimatedSessionSeconds: number[];
  diagnosticRecords?: LayoutDiagnosticRecord[];
};

type LayoutResult =
  | { status: "unsupported"; code: "unsupported_generation_domain" }
  | (LayoutDays & (
      | { status: "ok" }
      | { status: "insufficient"; issues: Array<{ code: "insufficient_candidates" }> }
    ));

interface GenerationLayoutApi {
  readonly SPLITS: readonly SplitDefinition[];
  generate(
    request: Record<string, any>,
    selector: CandidateSelector,
    options?: { enginePolicy?: EnginePolicy; diagnostics?: boolean },
  ): LayoutResult;
  supportsRequest(request: Record<string, any> | null | undefined): boolean;
  estimateTemplatesSeconds(templates: SelectedTemplate[], policy?: EnginePolicy): number;
}

type MetricDefinition = {
  id?: string;
  sourceName?: string;
  semantic: string;
  unit: string | null;
};

interface ExerciseMetricsApi {
  readonly DEFINITIONS: readonly MetricDefinition[];
  readonly MUSCLE_ATTRIBUTION_MAX_LENGTH: number;
  isMuscleToken(token: string): boolean;
  definitionsForIds(ids: string[]): { ok: true; value: MetricDefinition[] } | { ok: false; issues: string[] };
  validateRawIds(ids: string[], uuidIndex: Record<string, CatalogUuidEntry>, options?: { allowEmpty?: boolean }): { ok: boolean; issues: string[] };
  validateDefinitions(ids: string[], definitions: unknown[], options?: { allowEmpty?: boolean }): { ok: boolean; issues: string[] };
  validateTargets(ids: string[], targets: unknown): { ok: boolean; issues: string[] };
}

type CompilerIssue = {
  field: string;
  code: string;
  message?: string;
  issues?: unknown[];
};

type ValidationResult = {
  ok: boolean;
  issues: string[];
};

type ProgramEngineMode = "pending" | "worker" | "main" | "failed" | "disposed";

interface ProgramCompilerApi {
  readonly GENERATOR_VERSION: string;
  readonly BASELINE_VERSIONS: readonly string[];
  readonly PROGRAM_SCHEMA_VERSION: number;
  readonly MAX_SLOT_ALTERNATES: number;
  readonly SPLITS: Record<string, { compatibleDays: readonly number[]; variants: Record<number, SplitVariant> }>;
  readonly GOALS: readonly GenerationGoal[];
  readonly EXPERIENCES: readonly ExperienceLevel[];
  readonly TIME_CEILINGS: readonly number[];
  readonly PERIODIZATIONS: readonly PeriodizationPattern[];
  readonly PRECONDITION_COMPETENCIES: Readonly<Record<string, string>>;
  generateProgram(rawRequest: unknown, catalogSnapshot: unknown, options?: Record<string, any>): Record<string, any>;
  canonicalizeRequest(request: unknown, catalog: unknown): { ok: true; value: Record<string, any> } | { ok: false; issues: CompilerIssue[] };
  normalizeProgramRequest(request: unknown, catalog: unknown): { ok: true; value: Record<string, any> } | { ok: false; issues: CompilerIssue[] };
  generationIdentity(request: unknown, catalog: unknown, version?: string): string;
  availableSplits(request: Record<string, any>): string[];
  generatedDayNameKey(definition: Record<string, any>, dayId: string): string | null;
  findSubstitutions(program: unknown, slotId: string, context: unknown, catalog: unknown): Record<string, any>[];
  validateProgramDefinition(program: unknown, catalogSnapshot: unknown, customExerciseDefinitions?: unknown[]): ValidationResult;
  validateProgramDefinitionStructure(program: unknown, customExerciseDefinitions?: unknown[]): ValidationResult;
  canonicalizeProgramDefinition(program: Record<string, any>): Record<string, any>;
  validateCustomExerciseDefinitions(definitions: unknown, catalogSnapshot?: unknown): ValidationResult;
  prescriptionsForCycle(program: unknown, cycleNumber: number): Record<string, any>[];
  estimateDaySeconds(day: Record<string, any>, cycleIndex?: number, catalogSnapshot?: unknown, options?: Record<string, any>): number;
  metricDefinitionForName(name: string): { semantic: string; unit: string | null } | null;
}
