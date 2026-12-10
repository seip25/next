import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Auth, Mailer, Otp } from "../index.js";
import { base32Encode, base32Decode } from "../core/otp.js";

const SECRET = "otp-test-secret-key-at-least-32-chars!";

describe("2FA / OTP module (TOTP, QR, Recovery Codes, Email OTP, Auth Challenge)", () => {
  it("matches official RFC 6238 TOTP test vectors (SHA-1 and SHA-256)", () => {
    const sha1Secret = base32Encode(Buffer.from("12345678901234567890", "ascii"));
    assert.equal(Otp.generate(sha1Secret, { digits: 8, step: 30, algorithm: "sha1", timestamp: 59 * 1000 }), "94287082");
    assert.equal(Otp.generate(sha1Secret, { digits: 8, step: 30, algorithm: "sha1", timestamp: 1111111109 * 1000 }), "07081804");
    assert.equal(Otp.generate(sha1Secret, { digits: 8, step: 30, algorithm: "sha1", timestamp: 1234567890 * 1000 }), "89005924");

    const sha256Secret = base32Encode(Buffer.from("12345678901234567890123456789012", "ascii"));
    assert.equal(Otp.generate(sha256Secret, { digits: 8, step: 30, algorithm: "sha256", timestamp: 59 * 1000 }), "46119246");
  });

  it("verifies TOTP with clock window and blocks replay on same or older step", () => {
    const secret = Otp.generateSecret();
    assert.ok(base32Decode(secret).length === 20);

    const t0 = 1_700_000_010_000;
    const codeNow = Otp.generate(secret, { timestamp: t0 });
    const codePrev = Otp.generate(secret, { timestamp: t0 - 30_000 });
    const codeOld = Otp.generate(secret, { timestamp: t0 - 90_000 });

    const okNow = Otp.verify(` ${codeNow.slice(0, 3)}-${codeNow.slice(3)} `, secret, { timestamp: t0 });
    assert.equal(okNow.valid, true);
    assert.equal(okNow.delta, 0);

    const okPrev = Otp.verify(codePrev, secret, { timestamp: t0, window: 1 });
    assert.equal(okPrev.valid, true);
    assert.equal(okPrev.delta, -1);

    const tooOld = Otp.verify(codeOld, secret, { timestamp: t0, window: 1 });
    assert.equal(tooOld.valid, false);

    // Anti-replay: using the same step again is rejected
    const replayed = Otp.verify(codeNow, secret, { timestamp: t0, lastUsedStep: okNow.step });
    assert.equal(replayed.valid, false);
    assert.equal(replayed.replayed, true);
  });

  it("generates otpauth URI, QR matrix across versions 1..10, SVG, and terminal ASCII", () => {
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const uri = Otp.keyUri({ secret, account: "admin@example.com", issuer: "Seip Admin" });
    assert.match(uri, /^otpauth:\/\/totp\/Seip%20Admin:admin%40example\.com\?/);
    assert.match(uri, /secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP/);

    for (const sample of ["hi", "https://example.com/a", uri, "x".repeat(213)]) {
      const m = Otp.qrMatrix(sample);
      assert.equal(m.length, m[0].length);
      assert.ok(m.length >= 21 && m.length <= 57);
      // Top-left 7x7 finder corners must be dark
      assert.equal(m[0][0], true);
      assert.equal(m[0][6], true);
      assert.equal(m[6][0], true);
    }

    const svg = Otp.toSvg(uri, { size: 220 });
    assert.match(svg, /^<svg\b[^>]*width="220"[^>]*height="220"/);
    assert.match(svg, /<path d="M/);

    const term = Otp.toTerminal(uri);
    const lines = term.split("\n");
    assert.ok(lines.length > 10);
    const width = lines[0].length;
    assert.ok(lines.every((l) => l.length === width));
  });

  it("generates single-use recovery codes and removes consumed hashes", () => {
    const { codes, hashes } = Otp.generateRecoveryCodes(4);
    assert.equal(codes.length, 4);
    assert.equal(hashes.length, 4);
    assert.match(codes[0], /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // Verify case-insensitive without hyphen
    const res1 = Otp.verifyRecoveryCode(codes[1].toLowerCase().replace("-", ""), hashes);
    assert.equal(res1.valid, true);
    assert.equal(res1.remaining.length, 3);

    // Reusing the same recovery code fails against `remaining`
    const resReuse = Otp.verifyRecoveryCode(codes[1], res1.remaining);
    assert.equal(resReuse.valid, false);
    assert.equal(resReuse.remaining.length, 3);

    // Also accepts JSON string stored in DB
    const resJson = Otp.verifyRecoveryCode(codes[0], JSON.stringify(res1.remaining));
    assert.equal(resJson.valid, true);
    assert.equal(resJson.remaining.length, 2);
  });

  it("sends and verifies Email OTP via Mailer memory transport with attempt cap", async () => {
    Mailer.clearOutbox();
    Otp.clearEmailCodes();

    const sent = await Otp.sendEmailCode({
      to: "user@example.com",
      from: "noreply@example.com",
      appName: "Seip App",
      maxAttempts: 2,
      mailerConfig: { transport: "memory" },
    });
    assert.equal(sent.sent, true);
    assert.equal(Mailer.outbox.length, 1);

    // Extract 6-digit code from outbox text
    const bodyText = Buffer.from(
      Mailer.outbox[0].raw.split("Content-Transfer-Encoding: base64\r\n\r\n")[1].split("\r\n--")[0].replace(/\r\n/g, ""),
      "base64"
    ).toString("utf8");
    const match = bodyText.match(/\b(\d{6})\b/);
    assert.ok(match, "6-digit OTP should be present in email body");

    assert.equal(Otp.verifyEmailCode("user@example.com", "000000").valid, false);
    assert.equal(Otp.verifyEmailCode("user@example.com", match[1]).valid, true);
    // Consumed after valid check
    assert.equal(Otp.verifyEmailCode("user@example.com", match[1]).reason, "missing");

    // Exhaustion check
    const created = Otp.createEmailCode({ identifier: "lock@example.com", maxAttempts: 2 });
    assert.equal(Otp.verifyEmailCode("lock@example.com", "999999").reason, "mismatch");
    assert.equal(Otp.verifyEmailCode("lock@example.com", "999999").reason, "attempts_exceeded");
    assert.equal(Otp.verifyEmailCode("lock@example.com", created.code).reason, "missing");
  });

  it("Auth 2FA challenge tokens are rejected as sessions and accepted only by verifyTwoFactorChallenge", async () => {
    const challenge = Auth.createTwoFactorChallenge({ id: 5, role: "admin" }, { secret: SECRET, expiresIn: "5m" });

    assert.equal(Auth.verifyToken(challenge, SECRET), null);
    assert.equal(
      await Auth.user(new Request("http://localhost/admin", { headers: { Authorization: `Bearer ${challenge}` } }), {
        secret: SECRET,
      }),
      null
    );

    const proxyRes = await Auth.handleProxy(
      new Request("http://localhost/admin", { headers: { Authorization: `Bearer ${challenge}` } }),
      { roleRoutes: { "/admin": ["admin"] }, secret: SECRET }
    );
    assert.equal(proxyRes.status, 307);

    const pending = Auth.verifyTwoFactorChallenge(challenge, SECRET);
    assert.equal(pending.id, 5);
    assert.equal(pending.role, "admin");
    assert.equal(pending._purpose, undefined);

    assert.equal(Auth.revoke(challenge, SECRET), true);
    assert.equal(Auth.verifyTwoFactorChallenge(challenge, SECRET), null);
  });
});
