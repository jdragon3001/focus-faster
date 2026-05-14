const CANCEL_PATTERNS = [
  /^cancel[.!]?$/i,
  /^never\s?mind/i,
  /^scratch\s+that/i,
  /^disregard/i,
  /^forget\s+(it|that|this)/i,
  /don'?t\s+(record|save|log|submit|do)\s+(this|that|it|anything)/i,
  /cancel\s+(this\s+)?(recording|entry|log|update)/i,
  /stop\s+(this\s+)?(recording|entry|log)/i,
  /^(oops|whoops|nope|nah)\s*[.!]?$/i,
];

export function isCancelIntent(transcript: string): boolean {
  const trimmed = transcript.trim();
  if (trimmed.length === 0) return false;
  return CANCEL_PATTERNS.some((p) => p.test(trimmed));
}
