// Single source of truth for the Claude model used by every Edge Function.
//
// Pinned to a dated version deliberately: undated aliases (claude-sonnet-5)
// float onto new releases, which silently changes behaviour of prompts tuned for
// structured JSON extraction. Dated IDs are eventually retired, though — the
// previous pin, claude-sonnet-4-20250514, started returning
// 404 not_found_error once it was withdrawn, which took voice logging down with
// no code change on our side. If you see that error, check the current list with:
//
//   curl https://api.anthropic.com/v1/models \
//     -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01"
export const CLAUDE_MODEL = 'claude-sonnet-4-5-20250929';
