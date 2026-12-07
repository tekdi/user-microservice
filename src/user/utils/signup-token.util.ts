import { createHmac } from "crypto";
import { sign, verify } from "jsonwebtoken";

/**
 * Proof that a mobile number passed OTP verification for learner self-signup.
 *
 * Learners register before they have an account, so they cannot present a
 * Keycloak token to POST /user/create. Instead, verify-otp (reason "signup")
 * issues this short-lived token, and create requires it for learner
 * self-registration, bound to the same mobile number.
 */
export const SIGNUP_TOKEN_HEADER = "x-signup-token";
const PURPOSE = "learner-signup";

export type SignupTokenCheck =
  | { ok: true }
  | { ok: false; reason: "missing" | "invalid" | "expired" | "mobile_mismatch" };

/**
 * Signing key derived from RBAC_JWT_SECRET. Using a derived key (not the
 * secret itself) means a signup token can never validate where other
 * RBAC_JWT_SECRET tokens are accepted, e.g. the forgot-password reset token,
 * whose handler looks users up by `sub` and would misbehave on a token
 * without one.
 */
export function deriveSignupTokenSecret(rbacJwtSecret: string): string {
  if (!rbacJwtSecret) {
    throw new Error("RBAC_JWT_SECRET is required to sign signup tokens");
  }
  return createHmac("sha256", rbacJwtSecret)
    .update("learner-signup-otp-token:v1")
    .digest("hex");
}

/** @param mobileWithCode the verified number as stored in the OTP hash, e.g. +919876543210 */
export function issueSignupToken(
  mobileWithCode: string,
  secret: string,
  expiresIn: string | number
): string {
  // A bare number ("1800") means seconds; jsonwebtoken would read the string
  // as milliseconds. Strings with a unit ("30m", "1h") pass through.
  const ttl =
    typeof expiresIn === "string" && /^\d+$/.test(expiresIn.trim())
      ? Number(expiresIn.trim())
      : expiresIn;
  return sign({ mobile: mobileWithCode, purpose: PURPOSE }, secret, {
    expiresIn: ttl as any,
  });
}

export function checkSignupToken(
  token: string | undefined,
  expectedMobileWithCode: string,
  secret: string
): SignupTokenCheck {
  if (!token) return { ok: false, reason: "missing" };
  let payload: any;
  try {
    payload = verify(token, secret);
  } catch (e) {
    return {
      ok: false,
      reason: e?.name === "TokenExpiredError" ? "expired" : "invalid",
    };
  }
  if (!payload || payload.purpose !== PURPOSE || typeof payload.mobile !== "string") {
    return { ok: false, reason: "invalid" };
  }
  if (payload.mobile !== expectedMobileWithCode) {
    return { ok: false, reason: "mobile_mismatch" };
  }
  return { ok: true };
}
