type ExerciseActionsMovement = {
  readonly libraryId?: string;
  readonly movementId?: string;
  readonly programmed?: { readonly movementId?: string };
  readonly sourceExerciseId?: string;
};

type ExerciseActionsProgramExercise = {
  readonly primary?: string;
  readonly notes?: string;
};

type ExerciseActionsDraftExercise = ExerciseActionsMovement & {
  readonly displayName?: string;
  readonly substitution?: {
    readonly replacement?: ExerciseActionsMovement;
    readonly original?: ExerciseActionsMovement;
  };
  readonly programmed?: ExerciseActionsProgramExercise & { readonly movementId?: string };
  readonly discomfort?: readonly { readonly exerciseId: string }[];
  readonly setOrder: readonly string[];
  readonly status?: string;
  readonly skipReason?: string;
};

interface ExerciseActionsHost {
  $: typeof $;
  t: (key: string, values?: object) => string;
  tp: typeof tp;
  exerciseDisplayName: typeof exerciseDisplayName;
  sessionExercise: typeof sessionExercise;
  muscleListLabel: typeof muscleListLabel;
  last: typeof last;
  previousSetsLine: typeof previousSetsLine;
  focusCanAddSet: typeof focusCanAddSet;
  exerciseActionIcon: typeof exerciseActionIcon;
}

interface Window {
  TauriferExerciseActionsUi: {
    create(host: ExerciseActionsHost): {
      renderHeader(exId: string, draftEx: ExerciseActionsDraftExercise, progEx: ExerciseActionsProgramExercise | null | undefined): void;
      renderStatus(draftEx: Pick<ExerciseActionsDraftExercise, "status" | "skipReason">): void;
    };
  };
}
