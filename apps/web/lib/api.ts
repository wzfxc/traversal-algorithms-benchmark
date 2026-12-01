/** Client of the HTTP API. */
import {
  decodeEnvelope,
  type ApiError,
  type GridRouteRequest,
  type RouteResult,
} from '@pathfinding/shared';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export class RequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RequestError';
  }
}

export interface SearchResponse {
  result: RouteResult;
  /** `[type, node, prev]` triples. */
  events: Int32Array;
}

/** Read a search response: plain JSON, or the binary envelope when it carries a trace. */
export async function readSearchResponse(response: Response): Promise<SearchResponse> {
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as ApiError | undefined;
    throw new RequestError(
      body?.error.code ?? 'http_error',
      body?.error.message ?? `HTTP ${response.status}`,
    );
  }
  if (response.headers.get('content-type')?.startsWith('application/octet-stream')) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    const { body, data } = decodeEnvelope<RouteResult>(bytes);
    const { offset = 0, length = 0 } = body.trace ?? {};
    return { result: body, events: data.slice(offset, offset + length) };
  }
  return { result: (await response.json()) as RouteResult, events: new Int32Array(0) };
}

export async function searchGrid(
  request: GridRouteRequest,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/grid/route`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    });
  } catch (cause) {
    throw new RequestError('unreachable', String(cause));
  }
  return readSearchResponse(response);
}
