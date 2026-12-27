import { spawn } from "node:child_process";

export type SpawnResult = {
  code: number | null;
  timedOut: boolean;
};

export type CaptureResult = SpawnResult & {
  stdout: string;
  stderr: string;
};

/** 用参数数组启动命令，不经过 shell。标准输出和标准错误丢弃，避免把原始输出交给调用方。 */
export function runCommand(
  file: string,
  args: string[],
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      shell: false,
      env,
      stdio: ["ignore", "ignore", "ignore"],
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);

    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut });
    });
  });
}

const CAPTURE_LIMIT = 16_384;

function appendLimited(current: string, chunk: Buffer | string): string {
  if (current.length >= CAPTURE_LIMIT) {
    return current;
  }
  const next = current + chunk.toString();
  return next.length > CAPTURE_LIMIT ? next.slice(0, CAPTURE_LIMIT) : next;
}

/** 捕获有上限的标准输出和标准错误，只给进程内部做错误分类。 */
export function runCommandCapture(
  file: string,
  args: string[],
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
): Promise<CaptureResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      shell: false,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer | string) => {
      stdout = appendLimited(stdout, chunk);
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr = appendLimited(stderr, chunk);
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut, stdout, stderr });
    });
  });
}

export function tunnelEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin",
    HOME: base.HOME,
    USER: base.USER,
    LOGNAME: base.LOGNAME,
    TMPDIR: base.TMPDIR,
  };
  if (base.SSH_AUTH_SOCK) {
    env.SSH_AUTH_SOCK = base.SSH_AUTH_SOCK;
  }
  return env;
}
