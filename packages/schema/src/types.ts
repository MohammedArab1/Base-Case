export type Difficulty = 'easy' | 'medium' | 'hard'

export type ProblemLanguage = 'python' | 'typescript' | 'javascript' | 'java' | 'go'

export type ReferenceLanguage = 'python' | 'typescript' | 'java' | 'go'

export type ReferenceKind = 'syntax' | 'function' | 'method' | 'type' | 'recipe' | 'error'

export interface ReferenceEntry {
  readonly id: string
  readonly kind: ReferenceKind
  readonly symbol: string
  readonly title: string
  readonly aliases: readonly string[]
  readonly summary: string
  readonly body: string
  readonly example?: string
  readonly returns?: string
  readonly complexity?: string
  readonly seeAlso: readonly string[]
}

export interface ReferenceFile {
  readonly schemaVersion: 1
  readonly language: ReferenceLanguage
  readonly version: string
  readonly license: string
  readonly attribution: string
  readonly entries: readonly ReferenceEntry[]
}

export interface ReferencePackManifest {
  readonly schemaVersion: 1
  readonly id: string
  readonly name: string
  readonly version: string
  readonly license: string
  readonly attribution: string
  readonly files: readonly string[]
}

export type ValueType =
  | 'int'
  | 'long'
  | 'double'
  | 'boolean'
  | 'string'
  | 'char'
  | 'int[]'
  | 'long[]'
  | 'double[]'
  | 'boolean[]'
  | 'string[]'
  | 'int[][]'
  | 'string[][]'
  | 'ListNode'
  | 'TreeNode'

export type ReturnType = ValueType | 'void'

export interface ParamSpec {
  readonly name: string
  readonly type: ValueType
}

export interface MethodSpec {
  readonly name: string
  readonly params: readonly ParamSpec[]
  readonly returns: ReturnType
}

export interface FunctionSignature {
  readonly kind: 'function'
  readonly className: string
  readonly method: string
  readonly params: readonly ParamSpec[]
  readonly returns: ReturnType
  readonly mutates: readonly string[]
}

export interface DesignSignature {
  readonly kind: 'design'
  readonly className: string
  readonly constructor: readonly ParamSpec[]
  readonly methods: readonly MethodSpec[]
}

export type Signature = FunctionSignature | DesignSignature

export interface Limits {
  readonly timeMs: number
  readonly memoryMb: number
  readonly languageMultipliers?: Readonly<Record<string, number>>
}

export type Checker =
  | { readonly kind: 'exact' }
  | { readonly kind: 'unordered' }
  | { readonly kind: 'set-of-sets' }
  | {
      readonly kind: 'float'
      readonly absoluteTolerance?: number
      readonly relativeTolerance?: number
    }

export interface SolutionRef {
  readonly language: ProblemLanguage
  readonly path: string
  readonly time: string
  readonly space: string
  readonly isCanonical?: boolean
}

export interface Problem {
  readonly schemaVersion: 1
  readonly id: string
  readonly slug: string
  readonly title: string
  readonly difficulty: Difficulty
  readonly patterns: readonly string[]
  readonly statement: string
  readonly signature: Signature
  readonly limits: Limits
  readonly checker: Checker
  readonly tests: {
    readonly sample: string
    readonly hidden: string
  }
  readonly hints: string
  readonly solutions: readonly SolutionRef[]
  readonly explanation: string
  readonly commonMistakes: readonly string[]
  readonly followUps: readonly string[]
  readonly license: string
  readonly attribution: string
  readonly leetcodeSlug?: string
  readonly version?: number
}

export interface TestCase {
  readonly input: unknown
  readonly expected: unknown
  readonly notes?: string
  readonly performance?: boolean
}

export interface Hint {
  readonly level: 1 | 2 | 3 | 4
  readonly title: string
  readonly body: string
}

export interface HintFile {
  readonly hints: readonly Hint[]
}

export interface ContentCollection {
  readonly id: string
  /**
   * Collections in different packs that share a groupId are merged into one
   * app-level filter. Use this for study lists that span packs.
   */
  readonly groupId?: string
  readonly name: string
  readonly description: string
  readonly problems: readonly string[]
  readonly attribution?: string
  readonly url?: string
}

export interface PackManifest {
  readonly schemaVersion: 1
  readonly id: string
  readonly name: string
  readonly version: string
  readonly license: string
  readonly attribution: string
  /** Bundled packs marked optional stay off until the user enables them. */
  readonly optional?: boolean
  readonly problems: readonly string[]
  readonly designs: readonly string[]
  readonly lessons?: readonly string[]
  readonly collections?: readonly ContentCollection[]
}

export type LessonCategory = 'foundation' | 'data-structure' | 'algorithm' | 'system-design'

export interface LessonComplexityRow {
  readonly operation: string
  readonly time: string
  readonly space: string
  readonly note?: string
}

export interface LessonCheckQuestion {
  readonly question: string
  readonly answer: string
}

export interface LessonExerciseRefs {
  readonly problems: readonly string[]
  readonly designs: readonly string[]
}

export interface LessonConnections {
  readonly dataStructures: readonly string[]
  readonly algorithms: readonly string[]
}

export interface Lesson {
  readonly schemaVersion: 1
  readonly id: string
  readonly slug: string
  readonly title: string
  readonly category: LessonCategory
  readonly summary: string
  readonly difficulty: Difficulty
  readonly estimatedMinutes: number
  readonly order: number
  /** Optional subsection inside a category, such as a curriculum track. */
  readonly section?: string
  readonly tags: readonly string[]
  readonly prerequisites: readonly string[]
  readonly connections?: LessonConnections
  readonly content: string
  readonly keyPoints: readonly string[]
  readonly complexity: readonly LessonComplexityRow[]
  readonly exercises: LessonExerciseRefs
  readonly commonMistakes: readonly string[]
  readonly interviewNotes: readonly string[]
  readonly checkYourself: readonly LessonCheckQuestion[]
  readonly license: string
  readonly attribution: string
  readonly version?: number
}

export interface DesignRequirements {
  readonly functional: readonly string[]
  readonly nonFunctional: readonly string[]
}

export interface DesignScale {
  readonly writesPerDay: number
  readonly readsPerDay: number
  readonly retentionYears: number
}

export interface RubricDimension {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly levels: {
    readonly '1': string
    readonly '2': string
    readonly '3': string
    readonly '4': string
  }
}

export interface Rubric {
  readonly dimensions: readonly RubricDimension[]
}

export interface DesignScenario {
  readonly schemaVersion: 1
  readonly id: string
  readonly slug: string
  readonly title: string
  readonly difficulty: Difficulty
  readonly tags: readonly string[]
  readonly prompt: string
  readonly requirements: DesignRequirements
  readonly scale: DesignScale
  readonly rubric: string
  readonly reference: string
  readonly referenceScene?: string
  readonly checklist?: readonly string[]
  readonly followUps: readonly string[]
  readonly commonMistakes: readonly string[]
  readonly license: string
  readonly attribution: string
  readonly version?: number
}
