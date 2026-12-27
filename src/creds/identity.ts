export type CallerIdentity = {
  account: string;
  arn: string;
  role: string;
};

export type ExpectedIdentity = {
  account: string;
  role: string;
};

const PD_ACCOUNT = "071564830985";
const PD_ROLE = "AC2-ISG-OMCOM-PD-CORE-EKSRO";

function readText(vars: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = vars[key]?.trim();
  return value ? value : undefined;
}

export function expectedIdentity(env: string, vars: NodeJS.ProcessEnv = process.env): ExpectedIdentity {
  const prefix = `GLOBE_${env.toUpperCase()}`;
  return {
    account: readText(vars, `${prefix}_ACCOUNT`) ?? PD_ACCOUNT,
    role: readText(vars, `${prefix}_ROLE`) ?? PD_ROLE,
  };
}

/** 从 STS ARN 取出角色名。SSO 角色形如 AWSReservedSSO_<Role>_<hex>。 */
export function roleFromArn(arn: string): string | undefined {
  const assumed = arn.split(":assumed-role/")[1];
  if (!assumed) {
    return undefined;
  }
  const rolePart = assumed.split("/")[0];
  if (!rolePart) {
    return undefined;
  }
  const sso = /^AWSReservedSSO_(.+)_[0-9a-f]+$/i.exec(rolePart);
  return sso?.[1] ?? rolePart;
}

export function parseCallerIdentity(stdout: string): CallerIdentity | undefined {
  try {
    const parsed = JSON.parse(stdout) as { Account?: unknown; Arn?: unknown };
    if (typeof parsed.Account !== "string" || typeof parsed.Arn !== "string") {
      return undefined;
    }
    const role = roleFromArn(parsed.Arn);
    if (!role) {
      return undefined;
    }
    return { account: parsed.Account, arn: parsed.Arn, role };
  } catch {
    return undefined;
  }
}

export function identityMatches(actual: CallerIdentity, expected: ExpectedIdentity): boolean {
  return actual.account === expected.account && actual.role === expected.role;
}
