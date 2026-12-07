import { sign } from "jsonwebtoken";
import {
  checkSignupToken,
  deriveSignupTokenSecret,
  issueSignupToken,
} from "./signup-token.util";

describe("signup token", () => {
  const rbacSecret = "test-rbac-secret";
  const secret = deriveSignupTokenSecret(rbacSecret);
  const mobile = "+919876543210";

  it("accepts a token for the same verified mobile", () => {
    const token = issueSignupToken(mobile, secret, "30m");
    expect(checkSignupToken(token, mobile, secret)).toEqual({ ok: true });
  });

  it("rejects a missing token (shared registration link, direct API call)", () => {
    expect(checkSignupToken(undefined, mobile, secret)).toEqual({ ok: false, reason: "missing" });
    expect(checkSignupToken("", mobile, secret)).toEqual({ ok: false, reason: "missing" });
  });

  it("rejects a token verified for a different mobile number", () => {
    const token = issueSignupToken(mobile, secret, "30m");
    expect(checkSignupToken(token, "+911111111111", secret)).toEqual({
      ok: false,
      reason: "mobile_mismatch",
    });
  });

  it("rejects an expired token", () => {
    const token = issueSignupToken(mobile, secret, -10);
    expect(checkSignupToken(token, mobile, secret)).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a tampered or garbage token", () => {
    const token = issueSignupToken(mobile, secret, "30m");
    expect(checkSignupToken(token.slice(0, -2) + "xx", mobile, secret).ok).toBe(false);
    expect(checkSignupToken("not-a-jwt", mobile, secret)).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects other tokens signed with RBAC_JWT_SECRET itself (e.g. password reset)", () => {
    const resetLike = sign({ sub: "some-user", mobile, purpose: "learner-signup" }, rbacSecret);
    expect(checkSignupToken(resetLike, mobile, secret)).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects a correctly signed token issued for another purpose", () => {
    const other = sign({ mobile, purpose: "something-else" }, secret);
    expect(checkSignupToken(other, mobile, secret)).toEqual({ ok: false, reason: "invalid" });
  });

  it("treats a bare number as seconds, not milliseconds", () => {
    const token = issueSignupToken(mobile, secret, "1800");
    const { exp, iat } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    expect(exp - iat).toBe(1800);
  });

  it("derives a key different from the RBAC secret, and refuses an empty one", () => {
    expect(secret).not.toEqual(rbacSecret);
    expect(() => deriveSignupTokenSecret("")).toThrow();
  });
});
