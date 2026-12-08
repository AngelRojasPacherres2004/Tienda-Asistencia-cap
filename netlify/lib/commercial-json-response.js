import { gzipSync } from 'node:zlib';

// Compress before returning from the function: compression at the CDN happens
// too late to avoid the function's response payload limit.
export function commercialJsonResponse(value, headers = {}) {
  const body = JSON.stringify(value);
  const responseHeaders = { ...headers, 'Content-Type': 'application/json; charset=utf-8' };
  if (Buffer.byteLength(body) < 32 * 1024) {
    return { statusCode: 200, headers: responseHeaders, body };
  }
  return {
    statusCode: 200,
    headers: { ...responseHeaders, 'Content-Encoding': 'gzip' },
    isBase64Encoded: true,
    body: gzipSync(body).toString('base64'),
  };
}
