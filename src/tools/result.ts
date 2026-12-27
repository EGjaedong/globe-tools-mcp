import type { ToolFailure } from "../errors.js";

export function toolText(payload: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    isError,
  };
}

export function toolFailureResult(failure: ToolFailure) {
  return toolText(failure, true);
}
