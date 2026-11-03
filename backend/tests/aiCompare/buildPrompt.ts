/**
 * Builds the exact request both providers receive for a comparison case.
 *
 * The user-message layout mirrors chat() in services/llm.service.ts (the four
 * labeled blocks) so the comparison reflects what students actually send. The
 * baseline system prompt is the REAL production CHAT_SYSTEM_PROMPT (imported,
 * not copied), so it cannot drift from production.
 */

import { CHAT_SYSTEM_PROMPT } from '../../src/services/llm.service';
import type { CompareRequest, CompareMessage } from '../../src/services/aiCompare.service';

export interface CaseContext {
  course: string;
  topic: string;
  mastery: number;
  learningPath: string[];
  pathPosition?: string;
  weakAreas?: { topic: string; mastery: number }[];
  recentPerformance?: string;
  completedActivitiesSummary?: string;
}

export interface ComparisonCase {
  id: string;
  title: string;
  context: CaseContext;
  history: CompareMessage[];
  message: string;
  reviewerChecks: string[];
}

export function buildUserMessage(c: CaseContext, message: string): string {
  const studentContext = [
    `Course: ${c.course}`,
    `Authoritative learning path (in order, do not reorder): ${c.learningPath.join(' -> ') || 'not yet generated'}`,
    c.pathPosition ? `Path position: ${c.pathPosition}` : null,
    c.weakAreas && c.weakAreas.length > 0 ? `Other weak areas in this course: ${c.weakAreas.map((w) => `${w.topic} (${w.mastery}%)`).join(', ')}` : null,
    c.completedActivitiesSummary ? `Completed activity: ${c.completedActivitiesSummary}` : null,
  ].filter(Boolean).join('\n');

  const topicContext = [
    `Current topic: ${c.topic}`,
    `Current mastery on this topic: ${c.mastery}%`,
    c.recentPerformance ? `Recent performance: ${c.recentPerformance}` : null,
  ].filter(Boolean).join('\n');

  return [
    'STUDENT LEARNING CONTEXT:',
    studentContext,
    '',
    'CURRENT TOPIC CONTEXT:',
    topicContext,
    '',
    'AVAILABLE RESOURCE CONTEXT (only resources you may ever recommend, copied verbatim):',
    '(none available for this topic right now - do not invent one)',
    '',
    `Student's message: ${message}`,
  ].join('\n');
}

/** systemPrompt defaults to the production baseline; Phase 5 passes the improved variant. */
export function buildRequest(c: ComparisonCase, defaults: { maxTokens: number; temperature: number }, systemPrompt: string = CHAT_SYSTEM_PROMPT): CompareRequest {
  return {
    system: systemPrompt,
    history: c.history,
    user: buildUserMessage(c.context, c.message),
    maxTokens: defaults.maxTokens,
    temperature: defaults.temperature,
  };
}
