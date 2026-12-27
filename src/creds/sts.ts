import { ErrorCode, type ErrorCode as ErrorCodeType } from "../errors.js";
import type { CaptureResult } from "../proc/spawn.js";
import { parseCallerIdentity, type CallerIdentity } from "./identity.js";

const EXPIRED = /ExpiredToken|TokenRefreshRequired|expired/i;
const INVALID = /InvalidClientTokenId|SignatureDoesNotMatch|UnrecognizedClient|InvalidAccessKeyId|security token.*invalid/i;
const UNREACHABLE = /Could not connect|timed out|Timeout|NetworkError|ECONN|ENOTFOUND|EAI_AGAIN|Failed to connect/i;

export function classifyStsFailure(result: CaptureResult): ErrorCodeType {
  const text = `${result.stderr}\n${result.stdout}`;
  if (EXPIRED.test(text)) {
    return ErrorCode.CREDENTIALS_EXPIRED;
  }
  if (INVALID.test(text)) {
    return ErrorCode.CREDENTIALS_INVALID;
  }
  if (result.timedOut || UNREACHABLE.test(text)) {
    return ErrorCode.STS_UNREACHABLE;
  }
  return ErrorCode.STS_FAILED;
}

export function readStsIdentity(result: CaptureResult): CallerIdentity | undefined {
  if (result.timedOut || result.code !== 0) {
    return undefined;
  }
  return parseCallerIdentity(result.stdout);
}
