/**
 * /api/share: keeps a shared board so its link can be short (bench.ranax.co/s/<code>).
 *
 *   POST  the packed board as the body   →  { "code": "k7Xp2mQa" }
 *   GET   ?code=k7Xp2mQa                  →  the packed board, as text
 *
 * Boards are kept in the project's private Blob store (BLOB_READ_WRITE_TOKEN, set by Vercel): only this function
 * reads it, and only a board's code finds it. See _lib/shares.ts for what's accepted.
 */
import { get, put } from '@vercel/blob';
import { allowedOrigin, isShareCode, MAX_PACKED, problemWith, shareCode, sharePath } from './_lib/shares.js';

/** Lets this computer's own Bench (and the public one) ask, from the page. */
function corsHeaders(request: Request): Record<string, string> {
  const origin = allowedOrigin(request.headers.get('origin'));
  return origin === undefined
    ? {}
    : { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
}

const json = (request: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(request) } });

export function OPTIONS(request: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request: Request): Promise<Response> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > 2 * MAX_PACKED) return json(request, { error: 'That board is bigger than a link can hold.' }, 413);
  const packed = (await request.text()).trim();
  const problem = problemWith(packed);
  if (problem !== undefined) return json(request, { error: problem }, 400);
  const code = shareCode(packed);
  // The same board always has the same code, so writing it again changes nothing.
  await put(sharePath(code), packed, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'text/plain; charset=utf-8' });
  return json(request, { code });
}

export async function GET(request: Request): Promise<Response> {
  const code = new URL(request.url).searchParams.get('code') ?? '';
  if (!isShareCode(code)) return json(request, { error: 'There’s no board at that link.' }, 404);
  const found = await get(sharePath(code), { access: 'private' });
  if (found?.statusCode !== 200) return json(request, { error: 'There’s no board at that link.' }, 404);
  const packed = await new Response(found.stream).text();
  // A code is its board's hash: what it finds never changes.
  return new Response(packed, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable', ...corsHeaders(request) },
  });
}
