// Ceiling on decoded audio size — generous for a ~10 minute voice note at typical
// webm/opus or m4a bitrates, small enough to keep a single request cheap.
export const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15MB

// Checked against the base64 string BEFORE decoding — decoding a huge base64 string
// just to reject it wastes the allocation. Base64 inflates raw bytes by ~4/3.
export const MAX_AUDIO_BASE64_LENGTH = Math.ceil((MAX_AUDIO_BYTES * 4) / 3);
