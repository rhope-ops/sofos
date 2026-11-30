/**
 * Umbrella Scholar 6-part guide model and R30 isolated guided-question scorer.
 * Enforces R30: guided questions inside Scholar guides are scored strictly in
 * memory and NEVER record to local stats or telemetry batches.
 */

import { scoreItem } from './engine.mjs';

export const SCHOLAR_SECTIONS = [
  { key: 'summary', title: 'Summary' },
  { key: 'how_it_works', title: 'How It Works' },
  { key: 'on_the_job', title: 'On the Job' },
  { key: 'how_the_exam_asks', title: 'How the Exam Asks' }
];

/**
 * Validate that an Umbrella Scholar guide object contains the required fields
 * of the 6-part guide format (summary, how_it_works, on_the_job,
 * how_the_exam_asks, optional picture, guided_questions).
 * @param {object} guide Guide object from scholar-D*.json.
 * @returns {Array<string>} List of missing field names (empty when valid).
 */
export function validateScholarGuide(guide) {
  const missing = [];
  if (!guide || typeof guide !== 'object') {
    return ['guide'];
  }
  for (const field of ['id', 'title', 'domain', 'summary', 'how_it_works', 'on_the_job', 'how_the_exam_asks']) {
    if (!guide[field] || !String(guide[field]).trim()) {
      missing.push(field);
    }
  }
  if (!Array.isArray(guide.guided_questions)) {
    missing.push('guided_questions');
  }
  return missing;
}

/**
 * Score a Scholar guided question strictly in memory (R30).
 * Never mutates local stats or queues any telemetry event.
 * @param {object} item Guided question public item.
 * @param {*} response Canonical response.
 * @returns {object} Scoring result tagged with recordedToStats: false and recordedToTelemetry: false.
 */
export function scoreGuidedQuestion(item, response) {
  const result = scoreItem(item, response);
  return {
    ...result,
    recordedToStats: false,
    recordedToTelemetry: false
  };
}
