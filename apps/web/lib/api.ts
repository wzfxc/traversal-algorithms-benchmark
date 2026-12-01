/** Client of the HTTP API. */
import {
  decodeEnvelope,
  decodeNetwork,
  uk,
  type Anchor,
  type ApiError,
  type CompareRequest,
  type Experiment,
  type ExperimentRun,
  type ExperimentSummary,
  type GraphSummary,
  type GridRouteRequest,
  type Network,
  type OnlineExperiment,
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

/** A message for the user: the known codes in Ukrainian, otherwise what the server said. */
export function errorText(error: Error): string {
  const known: Record<string, string> = uk.errors;
  return (error instanceof RequestError && known[error.code]) || error.message;
}

export interface SearchResponse {
  result: RouteResult;
  /** `[type, node, prev]` triples. */
  events: Int32Array;
}

async function failure(response: Response): Promise<RequestError> {
  const body = (await response.json().catch(() => undefined)) as ApiError | undefined;
  return new RequestError(
    body?.error.code ?? 'http_error',
    body?.error.message ?? `HTTP ${response.status}`,
  );
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, init);
  } catch (cause) {
    throw new RequestError('unreachable', String(cause));
  }
  if (!response.ok) throw await failure(response);
  return response;
}

/** The JSON of a response and the binary data of its traces, if it carries any. */
async function readBody<T>(response: Response): Promise<{ body: T; data: Int32Array }> {
  if (response.headers.get('content-type')?.startsWith('application/octet-stream')) {
    return decodeEnvelope<T>(new Uint8Array(await response.arrayBuffer()));
  }
  return { body: (await response.json()) as T, data: new Int32Array(0) };
}

const withTrace = (result: RouteResult, data: Int32Array): SearchResponse => {
  const { offset = 0, length = 0 } = result.trace ?? {};
  return { result, events: data.slice(offset, offset + length) };
};

export async function readSearchResponse(response: Response): Promise<SearchResponse> {
  if (!response.ok) throw await failure(response);
  const { body, data } = await readBody<RouteResult>(response);
  return withTrace(body, data);
}

const post = (path: string, body: object, signal?: AbortSignal) =>
  request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

export async function searchGrid(
  body: GridRouteRequest,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  return readSearchResponse(await post('/grid/route', body, signal));
}

/** Several algorithms on one pair of points; the results keep the order of the runs. */
export async function compareRoutes(body: CompareRequest): Promise<SearchResponse[]> {
  const response = await post('/route/compare', body);
  const { body: answer, data } = await readBody<{ results: RouteResult[] }>(response);
  return answer.results.map((result) => withTrace(result, data));
}

export async function fetchGraphs(): Promise<GraphSummary[]> {
  const response = await request('/graphs');
  return ((await response.json()) as { graphs: GraphSummary[] }).graphs;
}

export async function fetchAnchors(graphId: string): Promise<Anchor[]> {
  const response = await request(`/graphs/${graphId}/anchors`);
  return ((await response.json()) as { anchors: Anchor[] }).anchors;
}

export async function fetchNearest(graphId: string, lat: number, lon: number): Promise<number> {
  const response = await request(`/graphs/${graphId}/nearest?lat=${lat}&lon=${lon}`);
  return ((await response.json()) as { vertex: number }).vertex;
}

export async function fetchNetwork(graphId: string, lines: boolean): Promise<Network> {
  const response = await request(`/graphs/${graphId}/network${lines ? '?lines=true' : ''}`);
  return decodeNetwork(new Uint8Array(await response.arrayBuffer()));
}

export async function fetchExperiments(): Promise<Experiment[]> {
  const response = await request('/experiments');
  return ((await response.json()) as { experiments: Experiment[] }).experiments;
}

export async function fetchExperiment(id: number): Promise<Experiment> {
  return (await request(`/experiments/${id}`)).json() as Promise<Experiment>;
}

export async function createExperiment(body: OnlineExperiment): Promise<Experiment> {
  return (await post('/experiments', body)).json() as Promise<Experiment>;
}

export async function fetchSummary(id: number, subset?: 'centres'): Promise<ExperimentSummary> {
  const query = subset ? `?subset=${subset}` : '';
  return (await request(`/experiments/${id}/summary${query}`)).json() as Promise<ExperimentSummary>;
}

/** Every run on one graph, page by page. */
export async function fetchAllRuns(id: number, graphId: string): Promise<ExperimentRun[]> {
  const runs: ExperimentRun[] = [];
  for (;;) {
    const response = await request(
      `/experiments/${id}/runs?graphId=${graphId}&limit=10000&offset=${runs.length}`,
    );
    const page = (await response.json()) as { total: number; runs: ExperimentRun[] };
    runs.push(...page.runs);
    if (page.runs.length === 0 || runs.length >= page.total) return runs;
  }
}

export const experimentCsvUrl = (id: number): string => `${API_URL}/experiments/${id}/export.csv`;
