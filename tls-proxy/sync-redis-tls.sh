set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CERT_DIR="$SCRIPT_DIR/certs"
TARGET="$CERT_DIR/redis.pem"
TMP="$CERT_DIR/redis.pem.tmp"
ACME_JSON="/etc/dokploy/traefik/dynamic/acme.json"
DOMAIN="redis.crmfy.uz"
CONTAINER="crmfy-web-elmrca-crmfy-redis-tls-1"
mkdir -p "$CERT_DIR"
python3 - "$ACME_JSON" "$DOMAIN" "$TMP" <<'PY'
import base64
import json
import sys
acme_path, domain, target = sys.argv[1:4]
with open(acme_path, "r", encoding="utf-8") as fh:
    data = json.load(fh)
certs = data.get("letsencrypt", {}).get("Certificates", [])
entry = None
for cert in certs:
    dom = cert.get("domain", {})
    if dom.get("main") == domain or domain in dom.get("sans", []):
        entry = cert
        break
if entry is None:
    raise SystemExit(f"certificate for {domain} not found in {acme_path}")
certificate = base64.b64decode(entry["certificate"]).decode("utf-8")
key = base64.b64decode(entry["key"]).decode("utf-8")
with open(target, "w", encoding="utf-8") as fh:
    fh.write(certificate)
    if not certificate.endswith("\n"):
        fh.write("\n")
    fh.write(key)
PY
chmod 600 "$TMP"
if [ ! -f "$TARGET" ] || ! cmp -s "$TMP" "$TARGET"; then
  mv "$TMP" "$TARGET"
  if docker ps -q -f "name=^/${CONTAINER}$" | grep -q .; then
    docker restart "$CONTAINER" >/dev/null
  fi
else
  rm -f "$TMP"
fi