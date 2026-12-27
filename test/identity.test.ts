import { describe, expect, it } from "vitest";
import { identityMatches, parseCallerIdentity, roleFromArn } from "../src/creds/identity.js";

describe("STS 身份", () => {
  it("从 SSO assumed-role ARN 取出权限集名称", () => {
    expect(
      roleFromArn(
        "arn:aws:sts::071564830985:assumed-role/AWSReservedSSO_AC2-ISG-OMCOM-PD-CORE-EKSRO_a801b993301031b8/user",
      ),
    ).toBe("AC2-ISG-OMCOM-PD-CORE-EKSRO");
  });

  it("非生产账号对不上 pd 的只读角色", () => {
    const identity = parseCallerIdentity(
      JSON.stringify({
        Account: "741553940416",
        Arn: "arn:aws:sts::741553940416:assumed-role/AWSReservedSSO_AC2-ISG-OMCOM-NPD-CORE-EKSWO_abc/user",
      }),
    );
    expect(identity).toBeDefined();
    expect(
      identityMatches(identity!, {
        account: "071564830985",
        role: "AC2-ISG-OMCOM-PD-CORE-EKSRO",
      }),
    ).toBe(false);
  });
});
