import { afterEach, describe, expect, it, vi } from "vitest";
import { configureLogger, logger } from "../src/logger.js";

afterEach(() => {
  vi.restoreAllMocks();
  configureLogger("info");
});

describe("logger", () => {
  it("info 级别不输出 debug", () => {
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    configureLogger("info");

    logger.debug("hidden");
    logger.info("visible");

    const text = write.mock.calls.map((call) => String(call[0])).join("");
    expect(text).not.toContain("hidden");
    expect(text).toContain("info visible");
  });

  it("debug 级别输出 debug", () => {
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    configureLogger("debug");

    logger.debug("probe");

    const text = write.mock.calls.map((call) => String(call[0])).join("");
    expect(text).toContain("debug probe");
  });

  it("无法识别的级别回退到 info", () => {
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    expect(configureLogger("verbose")).toBe("info");
    logger.debug("hidden");
    logger.warn("shown");

    const text = write.mock.calls.map((call) => String(call[0])).join("");
    expect(text).toContain("无法识别的 GLOBE_LOG_LEVEL=verbose");
    expect(text).not.toContain("hidden");
    expect(text).toContain("warn shown");
  });
});
