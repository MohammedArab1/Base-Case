import { contextBridge, ipcRenderer } from 'electron'
import { channels } from '../shared/ipc'
import type { Channel, IpcResult } from '../shared/ipc'
import type {
  AiEvent,
  AiFeedbackInput,
  AiModelsInput,
  AiModelSummary,
  AiRequest,
  AppInfo,
  AppSettings,
  BaseCaseApi,
  AttemptDetail,
  AttemptSummary,
  ContentPackSummary,
  DataTransferResult,
  DesignAttemptDetail,
  DesignAttemptSummary,
  DesignDraft,
  DesignScenarioDetail,
  DesignScenarioSummary,
  DesignScenePayload,
  DiagnosticsReport,
  DraftInput,
  DraftRecord,
  ExportDesignAttemptInput,
  ExportDesignAttemptResult,
  GradeReviewInput,
  GradeReviewResult,
  JudgeRunEvent,
  JudgeStatus,
  LessonDetail,
  LessonProgress,
  LessonSummary,
  MistakeTag,
  PackImportKind,
  PackPreviewResult,
  ProblemDetail,
  ProblemNote,
  ProblemProgressEntry,
  ProblemSummary,
  ProgressSummary,
  ReferenceEntry,
  ReferenceLanguage,
  ReferencePackSummary,
  ReferenceSummary,
  ReviewPreview,
  ReviewQueue,
  RunInput,
  RunResult,
  SaveAiConfigInput,
  SaveDesignDraftInput,
  SaveDesignReviewInput,
  SaveDraftInput,
  SaveProblemNoteInput,
  ContentCollectionSummary,
  SetLessonCompleteInput,
  SettingsPatch,
  Stats,
  SubmitDesignInput,
  TagAttemptInput,
  TodaySummary,
} from '../shared/types'

interface BridgeError extends Error {
  code?: string
}

async function invoke<O>(channel: Channel, input?: unknown): Promise<O> {
  const result = (await ipcRenderer.invoke(channel, input)) as IpcResult<O>

  if (result?.ok) {
    return result.data
  }

  const error = new Error(result?.error?.message ?? 'The app returned an invalid IPC response.')
  error.name = 'BaseCaseIpcError'
  ;(error as BridgeError).code = result?.error?.code
  throw error
}

const api: BaseCaseApi = {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  app: {
    getInfo: () => invoke<AppInfo>(channels.appInfo),
    diagnostics: () => invoke<DiagnosticsReport>(channels.appDiagnostics),
    readClipboardText: () => invoke<string>(channels.appReadClipboardText),
    openLogsFolder: () => invoke<boolean>(channels.appOpenLogs),
  },
  content: {
    list: () => invoke<ProblemSummary[]>(channels.contentList),
    collections: () => invoke<ContentCollectionSummary[]>(channels.contentCollections),
    get: (problemId: string) => invoke<ProblemDetail>(channels.contentGet, problemId),
    search: (query: string) => invoke<ProblemSummary[]>(channels.contentSearch, query),
  },
  learn: {
    list: () => invoke<LessonSummary[]>(channels.learnList),
    get: (lessonId: string) => invoke<LessonDetail>(channels.learnGet, lessonId),
    progress: () => invoke<LessonProgress[]>(channels.learnProgress),
    setComplete: (input: SetLessonCompleteInput) =>
      invoke<LessonProgress>(channels.learnSetComplete, input),
  },
  reference: {
    list: (language?: ReferenceLanguage) =>
      invoke<ReferenceSummary[]>(channels.referenceList, language),
    search: (query: string, language?: ReferenceLanguage) =>
      invoke<ReferenceSummary[]>(channels.referenceSearch, { query, language }),
    get: (referenceId: string) => invoke<ReferenceEntry>(channels.referenceGet, referenceId),
    listPacks: () => invoke<ReferencePackSummary[]>(channels.referencePacksList),
    installPack: (url: string) => invoke<ReferencePackSummary>(channels.referencePacksInstall, url),
    removePack: (packId: string) =>
      invoke<ReferencePackSummary[]>(channels.referencePacksRemove, packId),
  },
  judge: {
    run: (input: RunInput) => invoke<RunResult>(channels.judgeRun, input),
    cancel: (requestId: string) => invoke<boolean>(channels.judgeCancel, requestId),
    status: () => invoke<JudgeStatus>(channels.judgeStatus),
    onEvent: (listener: (event: JudgeRunEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: JudgeRunEvent): void => {
        listener(payload)
      }
      ipcRenderer.on(channels.judgeEvent, handler)
      return () => {
        ipcRenderer.removeListener(channels.judgeEvent, handler)
      }
    },
  },
  drafts: {
    get: (input: DraftInput) => invoke<DraftRecord | null>(channels.draftGet, input),
    save: (input: SaveDraftInput) => invoke<void>(channels.draftSave, input),
  },
  attempts: {
    stats: () => invoke<Stats>(channels.attemptsStats),
    list: (problemId: string) => invoke<AttemptSummary[]>(channels.attemptsList, problemId),
    recent: (limit?: number) => invoke<AttemptSummary[]>(channels.attemptsRecent, limit),
    get: (attemptId: string) => invoke<AttemptDetail>(channels.attemptsGet, attemptId),
    tag: (input: TagAttemptInput) => invoke<AttemptDetail>(channels.attemptsTag, input),
  },
  mistakes: {
    list: () => invoke<MistakeTag[]>(channels.mistakesList),
  },
  review: {
    queue: () => invoke<ReviewQueue>(channels.reviewQueue),
    preview: (cardId: string) => invoke<ReviewPreview[]>(channels.reviewPreview, cardId),
    grade: (input: GradeReviewInput) => invoke<GradeReviewResult>(channels.reviewGrade, input),
  },
  progress: {
    summary: () => invoke<ProgressSummary>(channels.progressSummary),
    today: () => invoke<TodaySummary>(channels.progressToday),
    problems: () => invoke<ProblemProgressEntry[]>(channels.progressProblems),
  },
  data: {
    export: () => invoke<DataTransferResult>(channels.dataExport),
    import: () => invoke<DataTransferResult>(channels.dataImport),
  },
  notes: {
    get: (problemId: string) => invoke<ProblemNote>(channels.notesGet, problemId),
    save: (input: SaveProblemNoteInput) => invoke<ProblemNote>(channels.notesSave, input),
  },
  settings: {
    get: () => invoke<AppSettings>(channels.settingsGet),
    update: (patch: SettingsPatch) => invoke<AppSettings>(channels.settingsUpdate, patch),
  },
  packs: {
    list: () => invoke<ContentPackSummary[]>(channels.packsList),
    preview: (kind: PackImportKind) =>
      invoke<PackPreviewResult | null>(channels.packsPreview, kind),
    install: (token: string) => invoke<ContentPackSummary>(channels.packsInstall, token),
    uninstall: (packId: string) => invoke<void>(channels.packsUninstall, packId),
    setEnabled: (packId: string, enabled: boolean) =>
      invoke<ContentPackSummary[]>(channels.packsSetEnabled, { packId, enabled }),
  },
  design: {
    listScenarios: () => invoke<DesignScenarioSummary[]>(channels.designListScenarios),
    getScenario: (scenarioId: string) =>
      invoke<DesignScenarioDetail>(channels.designGetScenario, scenarioId),
    getDraft: (scenarioId: string) => invoke<DesignDraft>(channels.designGetDraft, scenarioId),
    saveDraft: (input: SaveDesignDraftInput) =>
      invoke<DesignDraft>(channels.designSaveDraft, input),
    submit: (input: SubmitDesignInput) =>
      invoke<DesignAttemptSummary>(channels.designSubmit, input),
    saveReview: (input: SaveDesignReviewInput) =>
      invoke<DesignAttemptDetail>(channels.designSaveReview, input),
    listAttempts: (scenarioId: string) =>
      invoke<DesignAttemptSummary[]>(channels.designListAttempts, scenarioId),
    getAttempt: (attemptId: string) =>
      invoke<DesignAttemptDetail>(channels.designGetAttempt, attemptId),
    exportAttempt: (input: ExportDesignAttemptInput) =>
      invoke<ExportDesignAttemptResult>(channels.designExportAttempt, input),
    getScene: () => invoke<DesignScenePayload>(channels.designGetScene),
    saveScene: (sceneJson: string) => invoke<void>(channels.designSaveScene, sceneJson),
    exportPng: (dataUrl: string) =>
      invoke<{ saved: boolean; path?: string }>(channels.designExportPng, dataUrl),
  },
  ai: {
    getStatus: () => invoke(channels.aiGetStatus),
    saveConfig: (input: SaveAiConfigInput) => invoke(channels.aiSaveConfig, input),
    listModels: (input: AiModelsInput) => invoke<AiModelSummary[]>(channels.aiListModels, input),
    testConnection: () => invoke(channels.aiTestConnection),
    preview: (request: AiRequest) => invoke(channels.aiPreview, request),
    run: (request: AiRequest) => invoke(channels.aiRun, request),
    cancel: (requestId: string) => invoke<boolean>(channels.aiCancel, requestId),
    feedback: (input: AiFeedbackInput) => invoke<void>(channels.aiFeedback, input),
    onEvent: (listener: (event: AiEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: AiEvent): void => {
        listener(payload)
      }
      ipcRenderer.on('ai:event', handler)
      return () => {
        ipcRenderer.removeListener('ai:event', handler)
      }
    },
  },
}

contextBridge.exposeInMainWorld('baseCase', api)
