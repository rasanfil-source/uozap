#!/usr/bin/env bash
# Prima installazione su Ubuntu. Nessun accesso a Google/WhatsApp, nessun avvio automatico.
set -euo pipefail
umask 077
if [[ $EUID -ne 0 ]]; then
  echo 'Esegui con sudo sulla VM Linux.' >&2
  exit 1
fi
if [[ $# -ne 1 ]]; then
  echo 'Uso: sudo bash install-server.sh /percorso/wa-scheduler' >&2
  exit 1
fi
source_dir=$(realpath -- "$1")
bundle_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
for required in package.json package-lock.json ritmo-demo.html src/index.js; do
  [[ -f "$source_dir/$required" ]] || { echo "Manca $required" >&2; exit 1; }
done
[[ -x /usr/bin/node ]] || { echo 'Installa prima Node 22.x (almeno 22.16) da una fonte ufficiale verificata.' >&2; exit 1; }
/usr/bin/node --input-type=module -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a!==22||b<16)process.exit(1)' || {
  echo 'Node 22.x (almeno 22.16) richiesto.' >&2; exit 1;
}
command -v npm >/dev/null
command -v runuser >/dev/null
for existing in /opt/ritmo /etc/ritmo/ritmo.env /var/lib/ritmo/installation.json; do
  if [[ -e $existing || -L $existing ]]; then
    echo "Installazione esistente ($existing): fermo tutto per non sovrascrivere dati o configurazioni." >&2
    exit 1
  fi
done
if ! id ritmo >/dev/null 2>&1; then
  useradd --system --user-group --home-dir /var/lib/ritmo --no-create-home --shell /usr/sbin/nologin ritmo
fi
[[ $(id -u ritmo) -ne 0 ]] || { echo 'Utente ritmo non valido.' >&2; exit 1; }
install -d -o root -g ritmo -m 0750 /etc/ritmo
install -d -o ritmo -g ritmo -m 0700 /var/lib/ritmo
# Only promote a checked tree. An interrupted install leaves the destination free.
stage=$(mktemp -d /opt/ritmo-stage.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
for directory in src scripts web test; do
  cp -R -- "$source_dir/$directory" "$stage/"
done
for file in package.json package-lock.json ritmo-demo.html; do
  install -o ritmo -g ritmo -m 0640 "$source_dir/$file" "$stage/$file"
done
chown -R ritmo:ritmo "$stage"
(
  cd "$stage"
  cache=$(mktemp -d)
  trap 'rm -rf -- "$cache"' EXIT
  chown ritmo:ritmo "$cache"
  runuser -u ritmo -- env HOME=/var/lib/ritmo npm_config_cache="$cache" npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  runuser -u ritmo -- /usr/bin/node scripts/check.mjs
  runuser -u ritmo -- /usr/bin/node --test --test-timeout=20000 test/*.test.js
)
chown -R root:ritmo "$stage"
chmod -R u=rwX,g=rX,o= "$stage"
mv -T -- "$stage" /opt/ritmo
trap - EXIT
install -o root -g ritmo -m 0640 "$bundle_dir/server.env.example" /etc/ritmo/ritmo.env
install -o root -g root -m 0644 "$bundle_dir/ritmo-worker.service" /etc/systemd/system/ritmo-worker.service
install -o root -g root -m 0644 "$bundle_dir/ritmo-dashboard.service" /etc/systemd/system/ritmo-dashboard.service
systemctl daemon-reload
echo 'Installazione predisposta. Servizi NON avviati né abilitati.'
echo 'Resta da configurare SHEET_ID, installare la chiave Google privata e verificare Google/Firestore.'
echo 'DRY_RUN resta true. Nessun invio WhatsApp è stato effettuato.'
