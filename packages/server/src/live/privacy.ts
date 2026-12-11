// Privacy guard for live AI sessions (ADR 0005). Google may use and review what is sent to
// consumer Antigravity, so only the Founder's own text and public information may go out.
// This is a refusal list, run before a session can be requested and again right before it runs.
import { sensitiveKinds } from '../knowledge.ts';
import { LIVE_LIMITS } from '@acc/shared';

const PERSONAL: [string, RegExp][] = [
  ['email address', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
  ['phone number', /(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/],
  ['file path on this Mac', /(?:\/Users\/|~\/|\/Volumes\/|\/private\/|[A-Za-z]:\\)/],
  ['Obsidian link', /obsidian:\/\/|\[\[[^\]]+\]\]/],
  ['private network address', /\b(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)\b/i],
];

/** Plain reasons the text may not be sent to a live AI, or an empty list. */
export function privacyProblems(text: string): string[] {
  const out = [...sensitiveKinds(text)];
  for (const [kind, re] of PERSONAL) if (re.test(text)) out.push(kind);
  if (text.length > LIVE_LIMITS.promptChars) out.push(`more than ${LIVE_LIMITS.promptChars} characters`);
  return [...new Set(out)];
}

export function privacyCheck(text: string): string | null {
  const p = privacyProblems(text);
  return p.length ? `Not sent to the live AI: the prompt contains ${p.join(', ')}. Only your own text and public information may go to Gemini during the pilot.` : null;
}
