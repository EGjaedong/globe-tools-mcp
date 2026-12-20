import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** 编译后在 dist/，用 tsx 运行时在 src/。两种情况的上一级都是项目根目录。 */
export function projectRoot(fromUrl = import.meta.url): string {
  return path.resolve(path.dirname(fileURLToPath(fromUrl)), "..");
}

/**
 * 读取项目根目录的 .env。文件不存在时直接返回。
 * 已经存在于进程环境里的变量不会被 .env 覆盖。
 */
export function loadProjectEnv(root = projectRoot()): void {
  const envPath = path.join(root, ".env");
  if (!existsSync(envPath)) {
    return;
  }
  process.loadEnvFile(envPath);
}
