import { z } from 'zod'
import type {
  AiConceptContext,
  AiContext,
  AiDesignContext,
  AiFeedbackInput,
  AiModelsInput,
  AiRequest,
  AppSettings,
  DesignNotes,
  DesignRubricAnswers,
  DraftInput,
  EditorSettings,
  Failure,
  GradeReviewInput,
  RunInput,
  SaveAiConfigInput,
  SaveDesignDraftInput,
  SaveDraftInput,
  SetLessonCompleteInput,
  SettingsPatch,
  SubmitDesignInput,
  TagAttemptInput,
} from '../shared/types'

export const languageSchema = z.enum(['python', 'typescript', 'java', 'go'])

export const problemIdSchema = z.string().min(1).max(200)

export const lessonIdSchema = z
  .string()
  .min(3)
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/)

export const setLessonCompleteSchema: z.ZodType<SetLessonCompleteInput> = z.object({
  lessonId: lessonIdSchema,
  completed: z.boolean(),
}) as z.ZodType<SetLessonCompleteInput>

export const searchQuerySchema = z.string().max(200)

export const referenceLanguageSchema = z.enum(['python', 'typescript', 'java', 'go']).optional()

export const referenceIdSchema = z
  .string()
  .min(3)
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/)

export const referenceSearchSchema = z.object({
  query: z.string().max(200),
  language: referenceLanguageSchema,
})

export const referencePackUrlSchema = z
  .string()
  .min(1)
  .max(2000)
  .url()
  .refine((value) => value.startsWith('https://') || value.startsWith('http://'), {
    message: 'Reference packs must be downloaded over HTTP or HTTPS.',
  })

export const referencePackIdSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

export const attemptIdSchema = z.string().uuid()

export const cardIdSchema = z.string().uuid()

export const problemNoteSchema = z.object({
  problemId: problemIdSchema,
  notes: z.string().max(100_000),
})

export const packTokenSchema = z.string().uuid()

export const packImportKindSchema = z.enum(['archive', 'folder'])

export const packIdSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

export const packEnabledInputSchema = z.object({
  packId: packIdSchema,
  enabled: z.boolean(),
})

export const noInputSchema = z.undefined()

const failureSchema: z.ZodType<Failure> = z.object({
  index: z.number().int().nonnegative(),
  isSample: z.boolean(),
  status: z.string().max(100),
  input: z.unknown().optional(),
  expected: z.unknown().optional(),
  actual: z.unknown().optional(),
  userStdout: z.string().max(100_000),
  userStderr: z.string().max(100_000),
  runtimeMs: z.number().nonnegative(),
  memoryBytes: z.number().nonnegative(),
  error: z
    .object({
      type: z.string().max(200),
      message: z.string().max(10_000),
      stack: z.string().max(100_000),
      userLine: z.number().int().nonnegative(),
    })
    .optional(),
  message: z.string().max(10_000).optional(),
}) as z.ZodType<Failure>

export const runInputSchema: z.ZodType<RunInput> = z.object({
  problemId: problemIdSchema,
  language: languageSchema,
  code: z.string().max(200_000),
  mode: z.enum(['sample', 'submit', 'review']),
  plan: z.string().max(20_000).optional(),
  hintsUsed: z.number().int().min(0).max(50).optional(),
  solutionViewed: z.boolean().optional(),
  requestId: z.string().uuid().optional(),
}) as z.ZodType<RunInput>

export const requestIdSchema = z.string().uuid()

export const draftInputSchema: z.ZodType<DraftInput> = z.object({
  problemId: problemIdSchema,
  language: languageSchema,
}) as z.ZodType<DraftInput>

export const saveDraftSchema: z.ZodType<SaveDraftInput> = z.object({
  problemId: problemIdSchema,
  language: languageSchema,
  code: z.string().max(200_000),
  plan: z.string().max(20_000).optional(),
}) as z.ZodType<SaveDraftInput>

const reviewGradeSchema = z.enum(['again', 'hard', 'good', 'easy'])

export const gradeReviewSchema: z.ZodType<GradeReviewInput> = z.object({
  cardId: z.string().uuid(),
  grade: reviewGradeSchema,
}) as z.ZodType<GradeReviewInput>

export const tagAttemptSchema: z.ZodType<TagAttemptInput> = z.object({
  attemptId: z.string().uuid(),
  tagIds: z.array(z.string().min(1).max(100)).max(50),
}) as z.ZodType<TagAttemptInput>

export const recentAttemptsSchema = z.number().int().min(1).max(100).optional()

export const aiContextSchema: z.ZodType<AiContext> = z.object({
  problemId: problemIdSchema,
  language: languageSchema,
  code: z.string().max(200_000),
  failure: failureSchema.optional(),
  plan: z.string().max(20_000).optional(),
  question: z.string().max(2_000).optional(),
  priorHints: z.array(z.string().max(2_000)).max(10).optional(),
  hintLevel: z.number().int().min(1).max(4).optional(),
}) as z.ZodType<AiContext>

export const aiConfigSchema: z.ZodType<SaveAiConfigInput> = z.object({
  type: z.enum(['none', 'mock', 'openai-compatible']),
  baseUrl: z.string().max(2000),
  model: z.string().max(200),
  contextWindow: z.number().int().min(2048).max(2_000_000).optional(),
  headers: z.record(z.string().min(1).max(100), z.string().max(4000)).optional(),
  apiKey: z.string().max(10_000).optional(),
  clearKey: z.boolean().optional(),
}) as z.ZodType<SaveAiConfigInput>

export const aiModelsInputSchema: z.ZodType<AiModelsInput> = z.object({
  type: z.enum(['none', 'mock', 'openai-compatible']),
  baseUrl: z.string().max(2000),
  headers: z.record(z.string().min(1).max(100), z.string().max(4000)).optional(),
  apiKey: z.string().max(10_000).optional(),
}) as z.ZodType<AiModelsInput>

export const sceneJsonSchema = z.string().max(5_000_000)

export const pngDataUrlSchema = z.string().max(20_000_000)

export const designScenarioIdSchema = z.string().min(1).max(200)

export const designAttemptIdSchema = z.string().uuid()

const designNotesSchema: z.ZodType<DesignNotes> = z.object({
  requirements: z.string().max(20_000),
  api: z.string().max(20_000),
  dataModel: z.string().max(20_000),
  architecture: z.string().max(20_000),
  deepDives: z.string().max(20_000),
  tradeoffs: z.string().max(20_000),
  failureModes: z.string().max(20_000),
}) as z.ZodType<DesignNotes>

const designRubricAnswersSchema: z.ZodType<DesignRubricAnswers> = z.record(
  z.string().min(1).max(100),
  z.object({
    score: z.number().int().min(1).max(4),
    evidence: z.string().max(20_000),
  }),
) as z.ZodType<DesignRubricAnswers>

const aiConversationTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(4_000),
})

// Self-assessment may be incomplete while the learner is still writing notes,
// so 0 is allowed here; the context builder only sends scored dimensions.
const aiRubricAnswersSchema = z.record(
  z.string().min(1).max(100),
  z.object({
    score: z.number().int().min(0).max(4),
    evidence: z.string().max(20_000),
  }),
)

export const aiConceptContextSchema: z.ZodType<AiConceptContext> = z.object({
  lessonId: lessonIdSchema,
  question: z.string().min(1).max(2_000),
  section: z.string().min(1).max(200).optional(),
}) as z.ZodType<AiConceptContext>

export const aiDesignContextSchema: z.ZodType<AiDesignContext> = z.object({
  scenarioId: designScenarioIdSchema,
  notes: designNotesSchema,
  rubric: aiRubricAnswersSchema.optional(),
  question: z.string().max(2_000).optional(),
  history: z.array(aiConversationTurnSchema).max(20).optional(),
}) as z.ZodType<AiDesignContext>

const codingAiFeatureSchema = z.enum([
  'explain',
  'hint',
  'approach',
  'complexity',
  'mistakeTags',
  'explainBack',
])
const designAiFeatureSchema = z.enum(['designNotes', 'followUp'])
const conceptAiFeatureSchema = z.literal('concept')

export const aiRequestSchema: z.ZodType<AiRequest> = z.union([
  z.object({ feature: codingAiFeatureSchema, context: aiContextSchema }),
  z.object({ feature: designAiFeatureSchema, design: aiDesignContextSchema }),
  z.object({ feature: conceptAiFeatureSchema, concept: aiConceptContextSchema }),
]) as z.ZodType<AiRequest>

export const aiFeedbackSchema: z.ZodType<AiFeedbackInput> = z.object({
  feature: z.enum([
    'explain',
    'hint',
    'approach',
    'complexity',
    'mistakeTags',
    'explainBack',
    'designNotes',
    'followUp',
    'concept',
  ]),
  reason: z.enum(['unhelpful', 'leaky', 'wrong', 'other']),
  comment: z.string().max(2_000).optional(),
}) as z.ZodType<AiFeedbackInput>

export const saveDesignDraftSchema: z.ZodType<SaveDesignDraftInput> = z.object({
  scenarioId: designScenarioIdSchema,
  sceneJson: sceneJsonSchema.optional(),
  notes: designNotesSchema.optional(),
  rubric: designRubricAnswersSchema.optional(),
}) as z.ZodType<SaveDesignDraftInput>

export const submitDesignSchema: z.ZodType<SubmitDesignInput> = z.object({
  scenarioId: designScenarioIdSchema,
  sceneJson: sceneJsonSchema,
  notes: designNotesSchema,
  rubric: designRubricAnswersSchema,
}) as z.ZodType<SubmitDesignInput>

export const exportDesignAttemptSchema = z.object({
  attemptId: designAttemptIdSchema,
  pngDataUrl: pngDataUrlSchema.optional(),
})

const editorSettingsSchema: z.ZodType<EditorSettings> = z.object({
  fontSize: z.number().int().min(10).max(24),
  tabSize: z.number().int().min(2).max(8),
  wordWrap: z.boolean(),
}) as z.ZodType<EditorSettings>

const aiFeatureSettingsSchema = z.object({
  explain: z.boolean().default(true),
  hint: z.boolean().default(true),
  approach: z.boolean().default(true),
  complexity: z.boolean().default(true),
  mistakeTags: z.boolean().default(true),
  explainBack: z.boolean().default(true),
  designNotes: z.boolean().default(true),
  followUp: z.boolean().default(true),
  concept: z.boolean().default(true),
})

export const appSettingsSchema: z.ZodType<AppSettings> = z.object({
  theme: z.enum(['system', 'light', 'dark']),
  language: languageSchema,
  editor: editorSettingsSchema,
  aiEnabled: z.boolean().default(false),
  aiFeatures: aiFeatureSettingsSchema.default({
    explain: true,
    hint: true,
    approach: true,
    complexity: true,
    mistakeTags: true,
    explainBack: true,
    designNotes: true,
    followUp: true,
    concept: true,
  }),
  dailyGoalMinutes: z.number().int().min(5).max(480),
  reviewDailyLimit: z.number().int().min(1).max(200).default(20),
  newCardsPerDay: z.number().int().min(0).max(100).default(10),
  reviewReminders: z.boolean(),
  onboardingCompleted: z.boolean().default(false),
  enabledBundledPacks: z.array(packIdSchema).max(50).default([]),
}) as z.ZodType<AppSettings>

export const settingsPatchSchema: z.ZodType<SettingsPatch> = z.object({
  theme: z.enum(['system', 'light', 'dark']).optional(),
  language: languageSchema.optional(),
  editor: z
    .object({
      fontSize: z.number().int().min(10).max(24).optional(),
      tabSize: z.number().int().min(2).max(8).optional(),
      wordWrap: z.boolean().optional(),
    })
    .optional(),
  aiEnabled: z.boolean().optional(),
  aiFeatures: z
    .object({
      explain: z.boolean().optional(),
      hint: z.boolean().optional(),
      approach: z.boolean().optional(),
      complexity: z.boolean().optional(),
      mistakeTags: z.boolean().optional(),
      explainBack: z.boolean().optional(),
      designNotes: z.boolean().optional(),
      followUp: z.boolean().optional(),
      concept: z.boolean().optional(),
    })
    .optional(),
  dailyGoalMinutes: z.number().int().min(5).max(480).optional(),
  reviewDailyLimit: z.number().int().min(1).max(200).optional(),
  newCardsPerDay: z.number().int().min(0).max(100).optional(),
  reviewReminders: z.boolean().optional(),
  onboardingCompleted: z.boolean().optional(),
  enabledBundledPacks: z.array(packIdSchema).max(50).optional(),
}) as z.ZodType<SettingsPatch>
