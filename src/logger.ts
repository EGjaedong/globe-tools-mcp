export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const DEFAULT_LEVEL: LogLevel = "info";

let currentLevel: LogLevel = DEFAULT_LEVEL;

export function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

/** 读取 GLOBE_LOG_LEVEL。缺省或无法识别时使用 info。 */
export function configureLogger(raw = process.env.GLOBE_LOG_LEVEL): LogLevel {
  if (raw === undefined || raw.trim() === "") {
    currentLevel = DEFAULT_LEVEL;
    return currentLevel;
  }

  const normalized = raw.trim().toLowerCase();
  if (!isLogLevel(normalized)) {
    currentLevel = DEFAULT_LEVEL;
    process.stderr.write(
      `${new Date().toISOString()} warn 无法识别的 GLOBE_LOG_LEVEL=${raw}，改用 ${DEFAULT_LEVEL}\n`,
    );
    return currentLevel;
  }

  currentLevel = normalized;
  return currentLevel;
}

export function currentLogLevel(): LogLevel {
  return currentLevel;
}

function write(level: LogLevel, message: string): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[currentLevel]) {
    return;
  }
  process.stderr.write(`${new Date().toISOString()} ${level} ${message}\n`);
}

export const logger = {
  debug(message: string): void {
    write("debug", message);
  },
  info(message: string): void {
    write("info", message);
  },
  warn(message: string): void {
    write("warn", message);
  },
  error(message: string): void {
    write("error", message);
  },
};
