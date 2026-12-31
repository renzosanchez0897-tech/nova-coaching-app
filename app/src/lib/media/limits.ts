// Photo and video limits, shared by the server and the browser. No server-only imports here, so client code can use it.

export const PHOTO_LIMIT_BYTES = 15 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

// A video is a clip from a phone camera: iPhone .mov (quicktime), Android or export .mp4, or .webm.
export const VIDEO_LIMIT_BYTES = 100 * 1024 * 1024;
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
