#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: $0 --out /absolute/outside-repo/directory --ip PRIVATE_LAN_IP" >&2
  exit 2
}

[[ $# -eq 4 && "$1" == "--out" && "$3" == "--ip" ]] || usage
output_dir="$2"
lan_ip="$4"
[[ "$output_dir" == /* ]] || { echo "output must be an absolute path" >&2; exit 1; }
[[ "$lan_ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "IP must be numeric IPv4" >&2; exit 1; }
IFS=. read -r first second third fourth <<< "$lan_ip"
for octet in "$first" "$second" "$third" "$fourth"; do
  [[ "$octet" =~ ^(0|[1-9][0-9]{0,2})$ && "$octet" -le 255 ]] || {
    echo "IP must be canonical numeric IPv4" >&2
    exit 1
  }
done
if ! { [[ "$first" -eq 10 ]] ||
  [[ "$first" -eq 172 && "$second" -ge 16 && "$second" -le 31 ]] ||
  [[ "$first" -eq 192 && "$second" -eq 168 ]]; }; then
  echo "certificate IP must be an RFC1918 private address" >&2
  exit 1
fi

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(cd -- "$script_dir/../../.." && pwd -P)"
umask 077
output_parent="$(dirname -- "$output_dir")"
output_name="$(basename -- "$output_dir")"
[[ "$output_name" != "." && "$output_name" != ".." ]] || { echo "output must be a dedicated directory" >&2; exit 1; }
[[ -d "$output_parent" ]] || { echo "output parent directory must already exist" >&2; exit 1; }
output_parent="$(cd -- "$output_parent" && pwd -P)"
if [[ -e "$output_parent/$output_name" ]]; then
  [[ -d "$output_parent/$output_name" ]] || { echo "output must be a directory" >&2; exit 1; }
  output_dir="$(cd -- "$output_parent/$output_name" && pwd -P)"
else
  output_dir="$output_parent/$output_name"
fi
case "$output_dir/" in
  "$repo_root"/*) echo "certificate material must be generated outside the repository" >&2; exit 1 ;;
esac
if [[ -e "$output_dir" ]]; then
  [[ "$(stat -c %u -- "$output_dir")" -eq "$(id -u)" && "$(stat -c %a -- "$output_dir")" == "700" ]] || {
    echo "existing output directory must be owned by this user with mode 0700" >&2
    exit 1
  }
  [[ -z "$(find "$output_dir" -mindepth 1 -maxdepth 1 -print -quit)" ]] || {
    echo "existing output directory must be empty" >&2
    exit 1
  }
else
  mkdir -- "$output_dir"
fi
[[ ! -e "$output_dir/server-key.pem" && ! -e "$output_dir/server-cert.pem" ]] || {
  echo "refusing to replace existing certificate material" >&2
  exit 1
}

openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 7 \
  -subj "/CN=$lan_ip" \
  -addext "subjectAltName=IP:$lan_ip" \
  -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
  -addext "extendedKeyUsage=serverAuth" \
  -keyout "$output_dir/server-key.pem" \
  -out "$output_dir/server-cert.pem" >/dev/null 2>&1
chmod 600 "$output_dir/server-key.pem"
chmod 644 "$output_dir/server-cert.pem"
echo "created a seven-day probe certificate in $output_dir (private key mode 0600)"
