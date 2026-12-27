const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;
const DEFAULT_SINCE_MS = 15 * 60 * 1000;
const MAX_RANGE_MS = 6 * 60 * 60 * 1000;
const MAX_BYTES = 32_768;

export type BuiltQuery = {
  expr: string;
  startNs: string;
  endNs: string;
  limit: number;
};

export function parseSince(raw: string | undefined): number | undefined {
  if (!raw) {
    return DEFAULT_SINCE_MS;
  }
  const match = /^(\d+)(m|h)$/.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  const amount = Number(match[1]);
  const unit = match[2] === "h" ? 60 * 60 * 1000 : 60 * 1000;
  const ms = amount * unit;
  if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_RANGE_MS) {
    return undefined;
  }
  return ms;
}

export function escapeLogQl(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function buildLogQuery(
  namespace: string,
  pattern: string | undefined,
  app: string | undefined,
  since: string | undefined,
  limit: number | undefined,
  now: number,
): BuiltQuery | undefined {
  if (!pattern && !app) {
    return undefined;
  }
  const rangeMs = parseSince(since);
  if (rangeMs === undefined) {
    return undefined;
  }
  const safeLimit = Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const labels = [`namespace="${escapeLogQl(namespace)}"`];
  if (app) {
    labels.push(`app="${escapeLogQl(app)}"`);
  }
  let expr = `{${labels.join(",")}}`;
  if (pattern) {
    expr += ` |= "${escapeLogQl(pattern)}"`;
  }
  return {
    expr,
    startNs: `${now - rangeMs}000000`,
    endNs: `${now}000000`,
    limit: safeLimit,
  };
}

export function redactLogLine(line: string): string {
  return line
    .replace(/(password|passwd|secret|token|authorization)\s*[=:]\s*([^\s,;]+)/gi, "$1=[redacted]")
    .replace(/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, "[redacted]")
    .replace(/\bAWS_SECRET_ACCESS_KEY\s*=\s*\S+/g, "AWS_SECRET_ACCESS_KEY=[redacted]")
    .replace(/\bAWS_SESSION_TOKEN\s*=\s*\S+/g, "AWS_SESSION_TOKEN=[redacted]");
}

export type LogLine = {
  ts: string;
  app: string | null;
  pod: string | null;
  container: string | null;
  line: string;
};

export function collectLogLines(
  payload: unknown,
  limit: number,
): { lines: LogLine[]; truncated: boolean } {
  const result = (payload as { data?: { result?: Array<{ stream?: Record<string, string>; values?: Array<[string, string]> }> } })
    ?.data?.result;
  const lines: LogLine[] = [];
  let bytes = 0;
  let truncated = false;

  for (const stream of result ?? []) {
    for (const [ts, raw] of stream.values ?? []) {
      if (lines.length >= limit) {
        truncated = true;
        break;
      }
      const line = redactLogLine(raw);
      bytes += line.length;
      if (bytes > MAX_BYTES) {
        truncated = true;
        break;
      }
      lines.push({
        ts: new Date(Number(ts) / 1e6).toISOString(),
        app: stream.stream?.app ?? null,
        pod: stream.stream?.pod ?? null,
        container: stream.stream?.container ?? null,
        line,
      });
    }
    if (truncated) {
      break;
    }
  }

  if (!truncated && (result ?? []).some((stream) => (stream.values?.length ?? 0) > 0) && lines.length >= limit) {
    truncated = true;
  }
  return { lines, truncated };
}
