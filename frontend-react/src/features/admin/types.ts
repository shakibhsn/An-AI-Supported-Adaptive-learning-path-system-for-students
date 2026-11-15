/**
 * Types of the Developer / Admin console's server responses (`/api/dev/*` and the course-exam runner). They describe exactly the fields the console
 * reads; the server may send more. Dates arrive as ISO strings.
 */

export interface StudentIdentity { id: string; name: string; email: string; studentId?: string | null }

// ---- testing access ----
export type TestingScope = 'TOPIC_ASSESSMENT' | 'TOPIC_FINAL' | 'COURSE_EXAM';
export interface TestingAttemptSummary { status: string; percentage: number | null; gradingPending?: number; needsReview?: number }
/** One row of the testing monitor. */
export interface TestingGrantRow {
  overrideId: string; scopeType: TestingScope; topicName?: string | null; difficulty?: string | null;
  state: string; effectiveStatus: string; grantStatus: string; sessionsUsed: number; maxSessions: number; expiresAt: string;
  student: StudentIdentity; attempts: TestingAttemptSummary[];
}
export interface TestingMonitorResponse { rows: TestingGrantRow[]; counts?: Record<string, number>; total: number }
export interface StudentTestingHistory { student: StudentIdentity; grants: (Pick<TestingGrantRow, 'scopeType' | 'topicName' | 'difficulty' | 'state' | 'effectiveStatus'> & { attempts: TestingAttemptSummary[] })[] }
/** A testing override as listed by GET /dev/testing-overrides (classic view). */
export interface TestingOverride {
  id: string; courseCode: string; scopeType: TestingScope; topicName?: string | null; difficulty?: string | null; studentId: string;
  status: string; sessionsUsed: number; maxSessions: number; listedQuestions: number; expiresAt: string; reason: string;
}
export interface TestingOverrideHistory {
  override: { status: string; sessionsUsed: number; maxSessions: number; createdAt: string; grantedById: string; revokedAt?: string | null; revokeReason?: string | null; expiresAt: string };
  attempts: { kind: string; status: string; startedAt: string; percentage?: number | null; reason?: string | null }[];
  events: { at: string; action: string; actorRole: string; reason?: string | null }[];
}
/** A registered student found by the testing-access search. */
export interface SelectableStudent extends StudentIdentity { role?: string; selectable: boolean; notSelectableReason?: string | null }
export interface StudentSearchResponse { students: SelectableStudent[]; total: number }
export type GrantItem = { type: 'TOPIC_ASSESSMENT'; topicIds: string[]; difficulties: string[] } | { type: 'TOPIC_FINAL'; topicIds: string[] };
export interface BatchGrantResult { userId: string; name?: string; email?: string; status: string; created: unknown[]; alreadyActive: unknown[]; error?: { message: string } | null }
export interface BatchGrantResponse { results: BatchGrantResult[]; totals: { granted: number; failed: number; alreadyActive: number; grantsCreated: number } }

// ---- grading, Teacher Review ----
export interface RubricCriterion { text: string; marks: number }
export interface GradingBudgets { enabled: boolean; rpm: number; tpm: number; workerConcurrency?: number; dailyRequests?: number; dailyTokens?: number }
export interface GradingStats {
  queued: number; running: number; done?: number; needsReview: number; callsLastHour: number; retriesLastHour: number; oldestQueuedSeconds?: number | null;
  budgets: GradingBudgets; today?: { calls: number; tokensUsed: number };
}
export interface GradingJob { id: string; stem: string; answerText: string; maxMarks: number; provisionalMarks?: number | null; reason?: string | null; rubric?: RubricCriterion[] | unknown }
export interface ReviewAnswer {
  questionId: string; question: string; answerText: string; maxMarks: number; reasons: string[]; rubric?: RubricCriterion[];
  reference?: { modelAnswer?: string } | null; ai?: { suggestedAwarded?: number | null; confidence?: number | null; feedback?: string | null } | null;
}
export interface FinalTestReview { attemptId: string; courseCode: string; topicName: string; isDevTest?: boolean; student: { name?: string; studentId?: string | null }; answers: ReviewAnswer[] }

// ---- overview, readiness, configuration, audit ----
export interface ContentGate { contentReady: boolean; shortAnswerNeeded: number; shortAnswerPublished: number; problemSolvingNeeded: number; problemSolvingPublished: number }
export interface CoverageRow { topicId: string; questionType: string; published: number; verifiedNotPublished: number; unverified: number; ok?: boolean }
export interface CoverageResponse { gate: ContentGate; rows: CoverageRow[] }
export interface AuditEntry { at: string; action: string; actorRole: string; actorId?: string | null; entityType: string; entityId?: string | null; reason?: string | null }
export interface ExamSection { type: string; count: number; marksEach: number; expectedMinutes: number }
export interface CourseExamRules { enabled: boolean; durationSeconds: number; passPercentage: number; maxAttempts: number; cooldownHours: number; minPoolDepth: number; structure: { sections: ExamSection[] } }
export interface ExamConfigReport { totalQuestions: number; totalMarks: number; workMinutes: number; durationMinutes: number; bufferPercent: number; errors: string[]; warnings: string[] }
export interface CourseExamConfigResponse { rules: CourseExamRules; topics: string[]; report: ExamConfigReport }

// ---- question bank ----
export interface BankQuestion {
  questionId: string; versionId: string; versionNo: number; stem: string; subtopic?: string | null; marks: number; expectedMinutes: number; complexity?: string | null;
  lifecycle?: string; verificationStatus: string; publicationStatus: string; outlineStatus?: string | null; outlineRef?: string | null; solutionStatus?: string | null;
}
export interface BankReview { at?: string; createdAt?: string; outcome: string; reviewerId?: string; reviewerName?: string | null; exceptionId?: string | null; note?: string | null; checklist?: Record<string, boolean> }
export interface BankVersion { versionNo: number; createdAt: string; difficulty: string; marks: number; verificationStatus: string; publicationStatus: string }
export interface BankQuestionDetail {
  stem: string; difficulty: string; marks: number; expectedMinutes: number; complexity?: string | null; outlineRef?: string | null; solutionStatus?: string | null;
  authorId?: string; authorName?: string | null; rubric?: RubricCriterion[] | unknown; reviews: BankReview[]; versions: BankVersion[];
}

// ---- course-exam runner (Developer practice run) ----
export interface RunnerQuestion { versionId: string; position?: number; type: string; marks: number; label?: string; stem: string; topicId?: string }
export interface RunnerAttempt { status: string; rev?: number; remainingMs?: number; questions?: RunnerQuestion[]; savedAnswers?: Record<string, string>; tab?: { confirmationRequired?: boolean } }
export interface RunnerResult { score: number; maxScore: number; percentage: number; passed: boolean; note?: string | null; perTopic: Record<string, { awarded: number; max: number }> }
export interface RunnerReviewItem {
  versionId: string; position?: number; stem: string; yourAnswer?: string | null; awarded: number; max: number;
  criteria?: { id: string; awarded: number; max: number; text?: string }[]; modelSolution?: { steps?: string[] } | null;
}

/** GET /course-exams/:code/state, as used by the console (the Developer's own practice attempt, if one is open). */
export interface CourseExamState { practiceOpenAttemptId?: string | null; managerRole?: string | null }
