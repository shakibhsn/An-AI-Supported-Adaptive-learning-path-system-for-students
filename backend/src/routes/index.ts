import { Router } from 'express';
import authRoutes from './auth.routes';
import coursesRoutes from './courses.routes';
import diagnosticRoutes from './diagnostic.routes';
import practiceRoutes from './practice.routes';
import followUpRoutes from './followUp.routes';
import learningPathRoutes from './learningPath.routes';
import onboardingRoutes from './onboarding.routes';
import materialsRoutes from './materials.routes';
import aiRoutes from './ai.routes';
import aiCompareRoutes from './aiCompare.routes';
import progressRoutes from './progress.routes';
import activityRoutes from './activity.routes';
import insightsRoutes from './insights.routes';
import assessmentRoutes from './assessment.routes';
import examRoutes from './exam.routes';
import devExamRoutes from './devExam.routes';
import profileRoutes from './profile.routes';
import booksRoutes from './books.routes';
import courseExamV2Routes from './courseExamV2.routes';
import { v2Enabled } from '../services/v2/runtime';

const router = Router();

router.use('/auth', authRoutes);
router.use('/courses', coursesRoutes);
router.use('/', diagnosticRoutes); // exposes /courses/:id/diagnostic and /diagnostic/submit
router.use('/', practiceRoutes); // exposes /courses/:id/practice and /practice/submit
router.use('/', followUpRoutes); // exposes /courses/:id/follow-up and /follow-up/submit
router.use('/', learningPathRoutes); // exposes /courses/:id/gaps, /learning-path/*
router.use('/', onboardingRoutes); // exposes /onboarding/state, /onboarding/path-preview, /onboarding/complete and the Developer-only /dev/onboarding*
router.use('/', materialsRoutes); // exposes /courses/:id/materials, /topics/:id/materials, /materials/:id/complete
router.use('/ai', aiRoutes);
router.use('/ai-compare', aiCompareRoutes); // dev/testing only: COMPARE_ENABLED=true and not production
router.use('/progress', progressRoutes);
router.use('/', activityRoutes); // exposes /activity/start, /activity/:id/heartbeat, /activity/:id/end, /activity/instant, /activity/summary
router.use('/', insightsRoutes); // exposes /courses/:id/mastery-map, /courses/:id/learning-profile, /courses/:id/path-history
if (process.env.NODE_ENV !== 'production') router.use('/dev/exam', devExamRoutes); // developer-only testing tools: never mounted in production
router.use('/', examRoutes); // Full Topic Exam: /topics/:id/exam/*, /exam-attempts/:id/* (unchanged; stays available)
if (v2Enabled()) router.use('/', courseExamV2Routes); // Course exam (Option B), testing sessions, question bank: OFF unless COURSE_EXAM_V2_ENABLED=true
router.use('/', assessmentRoutes); // exposes /topics/:id/assessment/state, /topics/:id/assessment/start, /assessment-attempts/:id/submit
router.use('/profile', profileRoutes); // exposes /profile/summary, /profile/activity, /profile/focus, /profile/assessment-improvement
router.use('/', booksRoutes); // exposes /topics/:id/books (Open Library - Phase 4)

export default router;
