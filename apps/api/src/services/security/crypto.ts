import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

export interface EncryptedEnvelope {
  v: 1;
  iv: string;
  tag: string;
  ciphertext: string;
}

export function encryptSecret(plaintext: string, key: Buffer): string {
  if (key.length !== 32) {
    throw new Error("Encryption key must be exactly 32 bytes for AES-256-GCM.");
  }
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedEnvelope = {
    v: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: encrypted.toString("base64")
  };
  return JSON.stringify(envelope);
}

export function decryptSecret(serializedEnvelope: string, key: Buffer): string {
  if (key.length !== 32) {
    throw new Error("Decryption key must be exactly 32 bytes for AES-256-GCM.");
  }
  const envelope = JSON.parse(serializedEnvelope) as EncryptedEnvelope;
  if (envelope.v !== 1 || !envelope.iv || !envelope.tag || !envelope.ciphertext) {
    throw new Error("Invalid encrypted token envelope format.");
  }
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(envelope.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
    decipher.final()
  ]);
  return decrypted.toString("utf8");
}

const SECRET_PATTERNS: RegExp[] = [
  /gh[pousr]_[A-Za-z0-9_]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /(?:client_secret|access_token|refresh_token|password|sas_token)\s*[:=]\s*["']?([A-Za-z0-9+/=._-]{12,})["']?/gi
];

export function redactSecrets(input: string): string {
  let output = input;
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, "[REDACTED_SECRET]");
  }
  return output;
}

export function scanForPotentialSecrets(content: string): Array<{ rule: string; line: number }> {
  const findings: Array<{ rule: string; line: number }> = [];
  const lines = content.split(/\r?\n/);
  const checks: Array<{ rule: string; regex: RegExp }> = [
    { rule: "github-token", regex: /gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}/ },
    { rule: "private-key-pem", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { rule: "azure-storage-key", regex: /AccountKey=[A-Za-z0-9+/=]{32,}/ },
    {
      rule: "hardcoded-secret-assignment",
      regex: /(?:client_secret|admin_password|sas_token|api_key)\s*=\s*"[^"$]{8,}"/
    }
  ];

  lines.forEach((lineText, idx) => {
    for (const check of checks) {
      if (check.regex.test(lineText)) {
        findings.push({ rule: check.rule, line: idx + 1 });
      }
    }
  });
  return findings;
}
