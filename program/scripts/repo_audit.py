"""Read-only repo hygiene audit. Never prints a matched secret value: only commit, path,
pattern name and a short fingerprint (first 4 chars + length)."""
import re, subprocess, sys, json, hashlib
from collections import defaultdict

REPO = sys.argv[1]
def git(*a):
    return subprocess.run(["git", "-C", REPO, *a], capture_output=True, text=True, errors="replace").stdout

PATTERNS = {
    "api-key in URL": re.compile(r"api[-_]?key=([A-Za-z0-9\-_]{8,})", re.I),
    "helius URL": re.compile(r"helius[-a-z0-9.]*\.(?:xyz|dev|com)[^\s\"'`]*", re.I),
    "privy secret": re.compile(r"(privy[_-]?app[_-]?secret\s*[=:]\s*\S+|privy_secret\S*|sk_(?:live|test)_[A-Za-z0-9]{8,})", re.I),
    "JSON keypair (64 bytes)": re.compile(r"\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]"),
    "base58 secret (87-88 chars)": re.compile(r"(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{87,88}(?![1-9A-HJ-NP-Za-km-z])"),
    "private key block": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "mnemonic/seed phrase field": re.compile(r"(mnemonic|seed[_ ]?phrase)\s*[=:]\s*[\"']?[a-z]+(?: [a-z]+){11,}", re.I),
    "generic secret assignment": re.compile(r"(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY)[A-Z_]*\s*=\s*[\"']?[A-Za-z0-9/+_\-]{16,}", re.I),
    "~/.config path with inline value": re.compile(r"\.config/abhaya/[a-z\-]+\s*[=:]\s*\S+"),
    "otp/email credential": re.compile(r"\botp\s*[=:]\s*\d{4,}", re.I),
}

def fp(v):
    return f"{v[:4]}…(len {len(v)}, sha {hashlib.sha256(v.encode()).hexdigest()[:8]})"

findings = defaultdict(list)
# full history, every branch: added lines only
log = git("log", "-p", "--all", "--no-color", "--format=COMMIT %H %ad %s", "--date=short", "-U0")
commit, path = None, None
for line in log.splitlines():
    if line.startswith("COMMIT "):
        commit = line[7:47]; continue
    if line.startswith("+++ "):
        path = line[6:] if line.startswith("+++ b/") else line[4:]; continue
    if not line.startswith("+") or line.startswith("+++"):
        continue
    body = line[1:]
    for name, rx in PATTERNS.items():
        for m in rx.finditer(body):
            v = m.group(0)
            if name == "base58 secret (87-88 chars)":
                # tx signatures are 87-88 base58 chars too; classify by context
                ctx = body.lower()
                kind = "tx signature (explorer/tx/sig context)" if ("/tx/" in ctx or "sig" in ctx or "signature" in ctx or "tx" in ctx) else "UNCLASSIFIED 87-88 char base58"
                findings[(name + ": " + kind)].append((commit[:8], path, fp(v)))
            else:
                findings[name].append((commit[:8], path, fp(v)))

out = {}
for k, v in findings.items():
    uniq = sorted(set(v))
    out[k] = {"count": len(v), "unique": len(uniq), "examples": uniq[:12]}
print(json.dumps(out, indent=1))
