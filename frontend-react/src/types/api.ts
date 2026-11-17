// Shapes of the existing backend responses used by the migrated screens (read from the backend controllers; nothing is invented).

export type Role = 'STUDENT' | 'DEVELOPER' | 'ADMIN' | string;

export interface User { id: string; name: string; studentId: string | null; email: string; role?: Role }
export interface AuthResult { token: string; user: User }

export interface Course { id: string; code: string; name: string; description?: string | null }

/** GET /progress (one row per course) */
export interface CourseProgress {
  courseId: string; courseCode: string; courseName: string;
  averageMastery: number | null; topicsAssessed: number;
  topicsCompleted: number; topicsTotal: number;           // topics whose Final Test the student passed / all topics of the course
  materialsCompleted: number; diagnosticAttempts: number; practiceAttempts: number; followUpAttempts: number;
}

/** GET /profile/summary */
export interface ProfileSummary {
  topicsCompleted: number; topicsTotal: number;
  overallProgress: number | null; learningTimeSeconds: number; coursesStudied: number;
  topicsStudied: number; topicsMastered: number; assessmentsCompleted: number; practiceCompleted: number;
}

export type MaterialType = 'VIDEO' | 'PLAYLIST' | 'ARTICLE' | 'PRACTICE' | 'DOCUMENT' | 'OTHER' | string;
export interface Material {
  id: string; topicId: string; topicName: string; title: string; description: string | null; type: MaterialType; url: string;
  provider: string | null; difficulty: string; durationMinutes: number | null; sortOrder: number;
  language: 'BN' | 'HI' | 'EN' | null; linkKind?: string; embeddable?: boolean; completed: boolean;
}
export interface TopicMaterials { topicId: string; topicName: string; materials: Material[] }
export interface CourseMaterials { courseId: string; topics: TopicMaterials[]; flat: Material[] }

export interface ChatReply { reply: string; source?: string; canContinue?: boolean; interactionId?: string }
export interface GapsResponse { ranked: { topic: string; score: number }[]; all: { topic: string; score: number }[] }

export interface Topic { id: string; name: string; courseId?: string }
export type MasteryStatus = 'Mastered' | 'Developing' | 'Needs Improvement' | 'Weak/Critical' | 'Not Started' | string;
/** GET /courses/:id/mastery-map */
export interface MasteryMapTopic { topicId: string; topic: string; score: number | null; status: MasteryStatus; reason?: string }
export interface MasteryMap { courseId: string; courseCode: string; topics: MasteryMapTopic[] }
/** GET /progress/:courseId */
export interface TopicProgress { topic: string; currentMastery: number; previousMastery: number | null; status: MasteryStatus; attempts: number; improvement: number | null }
export interface AssessmentImprovement { topicId: string; topic: string; hasPrevious: boolean; initialPercentage: number; latestPercentage: number; improvement: number }
/** GET /courses/:id/path-history */
export interface PathHistory {
  hasPrevious: boolean; message?: string;
  current: { sequenceOrder: number; topic: string; isRevision: boolean }[];
  comparison: { topic: string; status: 'completed' | 'carried_over' | 'new' | string; sequenceOrder?: number }[];
}
/** GET /learning-profile?courseId= */
export interface LearningProfile {
  strongTopics: string[]; developingTopics: string[]; needsImprovementTopics: string[];
  activity: { todaySeconds: number; weekSeconds: number; overallSeconds: number };
  practiceAccuracy: number | null; preferredResourceType: string | null; preferredResourceBasis: string;
}
export interface Insight { type: string; text: string }
export interface InsightsResponse { hasData: boolean; insights: Insight[] }
export interface ActivityByType { activityType: string; totalSeconds: number; count: number }
/** POST /ai/advisor */
export interface AdvisorResponse {
  enabled?: boolean; success?: boolean; code?: string; message?: string; fallback?: boolean; notGenerated?: boolean; provider?: string; generatedAt?: string; unchanged?: boolean; notice?: string;
  insights?: {
    weakTopics: { topic: string; reasons: string[] }[]; dataSufficient?: boolean; message?: string;
    suggestedNext: { action: string; topic: string; reason: string } | null;
    evidence: { assessmentsCompleted: number; practiceAnswers: number; studyMinutes: number } | null;
  };
  report?: {
    summary: string; nextStep: { action: string; topic: string; reason: string } | null; nextGoal?: string; encouragement?: string;
    recommendedMaterials?: { materialId?: string; title: string; topic: string; type: string; completed?: boolean; why: string }[];
  };
}

/** GET /courses/:id/diagnostic (the correct answer is never sent) */
export interface DiagnosticQuestion { id: string; topicId: string; topicName: string; question: string; optionA: string; optionB: string; optionC: string; optionD: string }
export interface TopicScore { topic: string; correct: number; total: number; score: number; status: string }
/** POST /diagnostic/submit */
export interface DiagnosticResult { attemptId: string; score: number; totalQuestions: number; topicScores: Record<string, TopicScore>; weakTopics: TopicScore[] }
/** GET /courses/:id/gaps (full rows) */
export interface GapsFull { ranked: TopicScore[]; all: TopicScore[] }
/** POST /ai/personalize */
export interface StudyPlan {
  summary: string;
  todaysPlan?: { activity: string; minutes?: number }[];
  topicGuidance?: { topic?: string; whyItMatters?: string; howToApproach?: string; recommendedMaterialTitles?: string[] }[];
  encouragement?: string;
}
export interface PersonalizeResponse { source?: string; data: StudyPlan }

/** GET /topics/:id/practice/next (practice reveals the answer after each choice, by design) */
export interface PracticeQuestion { id: string; topicId: string; topicName: string; question: string; options: { letter: string; text: string }[]; correctAnswer: string; explanation: string | null; difficulty: string; questionType?: string }
export interface PracticeNext { questions: PracticeQuestion[]; recommendation: { recommendedDifficulty: string; servedDifficulty?: string; reason: string } }
/** GET /courses/:id/follow-up (no answers) */
export interface FollowUpQuestion { id: string; topicId: string; topicName: string; question: string; options: { letter: string; text: string }[] }
/** POST /follow-up/submit */
export interface FollowUpResult { results: { topic: string; previousMastery: number | null; newMastery: number; status: string; improvement: number | null }[]; message?: string; pathStatus?: string }

// ---- Batch 5a: Topic Assessments (Easy / Medium / Hard). The backend keeps them untimed (assessmentTiming.timedAssessmentEnabled() is false). ----
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export interface TopicRow { id: string; name: string; courseId?: string; description?: string | null }
export interface LevelState { unlocked: boolean; bestPercentage: number | null; passThreshold: number | null }
/** GET /topics/:id/assessment/state */
export interface AssessmentState {
  topicId: string; topicName: string; difficulties: Record<Difficulty, LevelState>; lastAttempts: Record<Difficulty, string | null>;
  activeAttempt: { id: string; difficulty: Difficulty; startedAt: string } | null; timed: boolean; timerUnavailable?: boolean; timerUnavailableMessage?: string;
}
export interface AssessmentQuestion { id: string; questionType: 'MCQ' | 'SHORT_ANSWER' | 'PROBLEM_SOLVING' | string; question: string; subtopic: string | null; options?: { letter: string; text: string }[]; maxScore: number }
/** Onboarding (course -> self-reported weak topics -> initial path -> start). Self-reported weakness is the student's own statement, never assessed mastery. */
export type OnboardingMode = 'specific' | 'not_sure' | 'basics' | 'whole_course';
export interface OnboardingState {
  available: boolean; completed: boolean; completedAt: string | null; needsOnboarding: boolean; enrolledCourseIds: string[];
  selections: Record<string, { mode: OnboardingMode; topicIds: string[]; initialPathId: string | null; updatedAt: string }>;
}
export interface OnboardingPathItem { topicId: string; name: string; sequenceOrder: number; isRevision: boolean; estimatedMinutes: number; reason: 'self_reported' | 'prerequisite' | 'foundation' | 'course_structure' | string }
export interface OnboardingPath {
  mode: OnboardingMode; effectiveMode: OnboardingMode; fallbackReason: 'no_selection' | null; title: string; explanation: string; recommendedStartTopicId: string | null;
  limitations: string[]; items: OnboardingPathItem[]; selfReportedTopics: { id: string; name: string }[]; usesExistingResults: boolean;
}
/** POST /topics/:id/assessment/start (the answers are never sent) */
export interface AssessmentStart { attemptId: string; topicId: string; topicName: string; difficulty: Difficulty; resumed: boolean; questions: AssessmentQuestion[]; timed: boolean }
/** POST /assessment-attempts/:id/submit */
export interface AssessmentResult {
  attemptId: string; topicId?: string; topicName?: string; difficulty: Difficulty; status: string; score: number | null; maxScore: number | null; percentage: number | null;
  passThreshold: number | null; passed: boolean | null; unlockedNextDifficulty: Difficulty | null;
  subtopicBreakdown: Record<string, { percentage: number }>; weakSubtopics: string[]; masteryChanged?: boolean;
  topicMastery?: { previous: number | null; current: number; status: string } | null;
  /** 'AI_GRADED' = official; 'PROVISIONAL' = some written answers were not AI-marked (saved, no unlock, no mastery change) until re-checked. */
  gradingStatus?: 'AI_GRADED' | 'PROVISIONAL'; official?: boolean; notice?: string;
}
export interface ReviewQuestion {
  index: number; questionId: string; questionType: string; subtopic: string | null; question: string; maxScore: number; status: 'CORRECT' | 'INCORRECT' | 'PARTIAL' | 'UNANSWERED';
  earned: number; options?: { letter: string; text: string }[]; selectedAnswer?: string | null; correctAnswer?: string | null;
  submittedAnswer?: string | null; keyPoints?: string[]; evaluationFeedback?: string | null; evaluatedBy?: string | null;
  explanation: string | null; explanationMessage: string | null; solution?: { steps: string[]; example?: string } | null; solutionMessage?: string | null;
}
/** GET /assessment-attempts/:id/review (finished attempts only) */
export interface AssessmentReview {
  attemptId: string; difficulty: Difficulty; status: string; scored: boolean;
  summary: { total: number; correct: number; incorrect: number; partial: number; unanswered: number; score: number | null; maxScore: number | null; percentage: number | null; passThreshold: number | null; passed: boolean | null; unlockedNextDifficulty: Difficulty | null };
  weakSubtopics: string[]; questions: ReviewQuestion[]; subtopicBreakdown: Record<string, { percentage: number }>; topicId: string; topicName: string | null;
  mastery: { previous: number | null; current: number; status: string; source: 'THIS_ATTEMPT' | 'CURRENT' } | null; nextAction: { type: string; message: string } | null;
}

// ---- Batch 5b: Topic Final Test (the Full Topic Exam: timed by the server, autosaved, integrity-checked, graded on the server) ----
export interface ExamRulesView {
  durationMinutes: number; passPercentage: number; maxAttempts: number; cooldownHours: number; requestedQuestions: number; distribution: Record<string, number>;
  integrity: { freeWarnings: number; secondLeaveSubmitsImmediately: boolean; note: string };
}
export interface Prereq { met: boolean; required?: number; best?: number | null }
/** GET /topics/:id/exam/state */
export interface ExamState {
  topicId: string; topicName: string; eligible: boolean; unlocked: boolean; reason: string | null;
  prerequisites: { easy: Prereq; medium: Prereq; hard: Prereq }; missing?: string[];
  rules: ExamRulesView; availability: { plannedDurationMinutes: number; plannedQuestions: number; requestedQuestions: number; notice: string | null } | null;
  attempts: { used: number; remaining: number; passed: boolean; bestPercentage: number | null; achievementTitle: string | null; availableAt: string | null };
  canStart: boolean; blocked: { code: string; message: string } | null;
  activeAttempt: { id: string; deadlineAt: string; serverNow: string } | null; pendingResult: { attemptId: string; status: string; canRegrade?: boolean } | null;
  lastAttempt: { id: string; percentage: number | null; passed: boolean | null; submittedAt: string | null } | null; devTools?: boolean;
}
export interface ExamQuestion { id: string; questionType: 'MCQ' | 'SHORT_ANSWER' | 'PROBLEM_SOLVING' | 'CODING' | string; question: string; subtopic: string | null; maxScore: number; options?: { letter: string; text: string }[] }
export interface ExamTab { tabSwitchCount: number; warningState: string; confirmationRequired: boolean }
/** GET /exam-attempts/:id and POST /topics/:id/exam/start */
export interface ExamAttemptView {
  attemptId: string; topicId: string; status: string; isDevTest: boolean; testingSession: boolean; attemptNumber: number; rules: ExamRulesView; resumed?: boolean;
  questions?: ExamQuestion[]; savedAnswers?: Record<string, { selectedAnswer?: string; answerText?: string }>; rev?: number;
  timing?: { startedAt: string; deadlineAt: string; serverNow: string; remainingMs: number; graceMs: number }; tab?: ExamTab; shortage?: unknown;
  submitReason?: string | null; result?: ExamResult | null;
}
export interface ExamAnalysisItem {
  number: number; subtopic: string | null; status: string; awardedMarks: number | null; maxMarks: number; percentage: number | null; question: string; answerText: string | null;
  correctConcepts?: string[]; missingConcepts?: string[]; incorrectReasoning?: string[]; feedback?: string | null; statusNote?: string | null; confirmedByStaff?: boolean;
}
/** The result of a submitted Final Test (GET /exam-attempts/:id/result); while grading it is the provisional view (awaitingGrade). */
export interface ExamResult {
  attemptId: string; topicId?: string; topicName?: string | null; status?: string; isDevTest?: boolean; testingSession?: boolean;
  /** 'pending_regrade': the AI could not mark some written answers; saved, not official, no attempt used - `canRegrade` offers "Re-check marking". */
  canRegrade?: boolean; gradingStatus?: string;
  awaitingGrade?: boolean; provisional?: boolean; outcome?: string; passed?: boolean | null; percentage?: number | null; score?: number | null; maxScore?: number | null; passPercentage?: number | null;
  correctCount?: number; incorrectCount?: number; unansweredCount?: number; submitReason?: string; tabSwitchCount?: number; notice?: string; shortage?: Record<string, unknown> | null;
  byType?: Record<string, { correct: number; total: number; percentage: number }> | null; subtopicBreakdown?: Record<string, { percentage: number }>; weakSubtopics?: string[];
  improvement?: string[]; mastery?: { previous: number | null; current: number; status: string } | null;
  attempts?: { used: number | null; remaining: number | null; exhausted: boolean; nextAvailableAt: string | null };
  reviewAvailable?: boolean; reviewNote?: string | null; headline?: string; message?: string; achievement?: { title: string; message: string } | null;
  analysis?: ExamAnalysisItem[]; recommendations?: { items: { kind: string; title: string; detail: string; materials: { materialId: string; title: string; type: string; completed: boolean }[] }[] } | null;
  confirmed?: { score: number; outOf: number }; beingGraded?: number; awaitingReview?: number;
  queue?: { yourAnswersLeft: number; answersAhead: number; estimatedMinutes: number | null; note?: string } | null;
}
/** GET /exam-attempts/:id/review (only when the server opens it) */
export interface ExamReview {
  attemptId: string; topicId: string; topicName: string | null; passed: boolean | null; percentage: number | null; score: number | null; maxScore: number | null;
  summary: { correct: number; incorrect: number; partial: number; unanswered: number }; questions: (ReviewQuestion & { official?: boolean; solutionLabel?: string })[]; contentNote: string;
}
