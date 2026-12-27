export type AwsCredentials = {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
};

function readSecret(vars: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = vars[key]?.trim();
  return value ? value : undefined;
}

/** 从进程环境读取临时凭证。调用方不得把返回值写进工具结果或日志。 */
export function readAwsCredentials(vars: NodeJS.ProcessEnv = process.env): AwsCredentials | undefined {
  const accessKeyId = readSecret(vars, "AWS_ACCESS_KEY_ID");
  const secretAccessKey = readSecret(vars, "AWS_SECRET_ACCESS_KEY");
  const sessionToken = readSecret(vars, "AWS_SESSION_TOKEN");
  if (!accessKeyId || !secretAccessKey || !sessionToken) {
    return undefined;
  }
  return { accessKeyId, secretAccessKey, sessionToken };
}
