# Workflow: OTP, forgot password and password reset

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Covers OTP send/verify, password-reset links, OTP-based reset, authenticated password change, and set-password for SSO users.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Endpoints (all in `src/user/user.controller.ts`)

| Endpoint | Service method | Guard | Purpose |
|---|---|---|---|
| `POST /send-otp` | `sendOtp` (`user.service.ts:3265`) | none (CAPTCHA) | Send OTP by SMS for `reason` signup/forgot |
| `POST /verify-otp` | `verifyOtp` (`:3346`) | none | Verify OTP; for `forgot`, returns a reset token |
| `POST /password-reset-otp` | `sendPasswordResetOTP` (`:3523`) | none | Send a reset OTP (email/SMS) for a username |
| `POST /password-reset-link` | `sendPasswordResetLink` (`:161`) | none | Email a reset link containing a JWT |
| `POST /forgot-password` | `forgotPassword` (`:278`) | none | Set a new password using the reset JWT |
| `POST /reset-password` | `resetUserPassword` (`:2632`) | JWT | Change password (old password verified via Keycloak login) |
| `POST /set-password` | `setUserPassword` (`:2764`) | JWT | First password for SSO users (403 if a password already exists) |

## OTP design (stateless) [Confirmed]

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant U as UserService
    participant N as Notification service
    C->>U: POST /send-otp {mobile, reason, captchaToken}
    U->>U: otp = random OTP_DIGITS digits (or STATIC_OTP if STATIC_OTP_ENABLED)
    U->>U: expires = now + OTP_EXPIRY min, hash = HMAC-SHA256 of mobile.otp.reason.expires with SMS_KEY
    U->>N: SMS template OTP / SEND_OTP (skipped in static mode)
    U-->>C: { hash: "<hash>.<expires>" }
    C->>U: POST /verify-otp {mobile|username, otp, hash, reason}
    U->>U: reject if expired, else recompute HMAC and compare
    alt reason = forgot
        U-->>C: success + reset JWT (signed with RBAC_JWT_SECRET)
    else signup
        U-->>C: success
    end
```

- Nothing is stored server-side. The client holds `hash.expires` and sends it back (`:3286-3295`, `:3363-3450`).
- **Defaults:** `OTP_DIGITS` = 6, `OTP_EXPIRY` = 10 minutes, `STATIC_OTP` = `"1234"` when `STATIC_OTP_ENABLED=true` (`:131-135`).
- **HMAC key falls back** to the hard-coded string `'static-otp-fallback-key'` if `SMS_KEY` is unset (`:3259`). In that case anyone who knows the fallback could compute valid hashes **[Inferred]**.
- **No attempt counter and no single-use enforcement:** the same OTP and hash can be verified repeatedly until expiry, and wrong guesses are not limited (no throttle on `/verify-otp`) **[Inferred from code]**. With 6 digits and a 10-minute window, brute force is limited only by request rate.

## Reset link flow [Confirmed]

1. `POST /password-reset-link {username, redirectUrl}` → looks up the user and requires an email.
2. Creates a JWT `{sub: userId, email}` signed with **`RBAC_JWT_SECRET`**, expiry `PASSWORD_RESET_JWT_EXPIRES_IN` (`:197-209`).
3. Sends notification `context USER`, `key OnForgotPasswordReset` with replacements including `{resetToken}`, `{frontEndUrl}` (= `RESET_FRONTEND_URL/reset-password`) and **the caller-supplied `{redirectUrl}`** (`:218-233`).
4. `POST /forgot-password {token, newPassword}` → verifies the JWT, resets the password in Keycloak with an admin token, and sets `temporaryPassword = false` (`:278-389`).

Observations:
- The reset JWT and the RBAC token share the same secret (`RBAC_JWT_SECRET`) **[Confirmed]**. Separate keys would limit the blast radius of a leak.
- Whether the email template uses the caller-supplied `redirectUrl` in the link (an open-redirect or phishing risk) depends on the template in the notification service **[Needs confirmation]**.
- The endpoint is public, so anyone can trigger reset emails to any username (no CAPTCHA or throttle on this route) **[Inferred]**.

## Authenticated change and SSO set-password [Confirmed]

- `reset-password`: verifies the old password by attempting a Keycloak login, then resets via the admin API, and clears `temporaryPassword` (`:2632-2763`).
- `set-password`: reads the Keycloak credentials of the caller (`request.user.username`); if a `password` credential exists → 403; otherwise sets it and enables password authentication if it was disabled (`:2764-2909`).

## Questions for the project team

1. Is `STATIC_OTP_ENABLED` guaranteed to be `false` and `SMS_KEY` set in QA and production? **[Needs confirmation]**
2. Is OTP brute-force or replay protection handled upstream (gateway rate limits)? **[Needs confirmation]**
3. Does the `OnForgotPasswordReset` template use `{redirectUrl}`? **[Needs confirmation]**
