import type { AwsCredentials } from "./credentials.js";

/** AWS 子进程环境。不继承代理，也不把凭证交给调用方。 */
export function awsEnv(
  credentials: AwsCredentials,
  region: string,
  base: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return {
    PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    HOME: base.HOME,
    USER: base.USER,
    LOGNAME: base.LOGNAME,
    TMPDIR: base.TMPDIR,
    AWS_ACCESS_KEY_ID: credentials.accessKeyId,
    AWS_SECRET_ACCESS_KEY: credentials.secretAccessKey,
    AWS_SESSION_TOKEN: credentials.sessionToken,
    AWS_REGION: region,
    AWS_DEFAULT_REGION: region,
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_PAGER: "",
  };
}
