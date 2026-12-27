#!/bin/bash
# Shared loader for utm-up, utm-tunnel, and utm-vpn.
# Reads only GLOBE_* keys. Does not load AWS credentials.

utm_default_env_file() {
  if [[ -n "${GLOBE_ENV_FILE:-}" ]]; then
    printf '%s\n' "$GLOBE_ENV_FILE"
    return
  fi
  local script_dir
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  printf '%s\n' "$script_dir/../.env"
}

utm_load_globe_env() {
  local file="$1"
  local line key val
  if [[ ! -f "$file" ]]; then
    echo "找不到环境文件: $file" >&2
    return 1
  fi
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" =~ ^[[:space:]]*$ ]] && continue
    [[ "$line" =~ ^[[:space:]]*# ]] && continue
    [[ "$line" == *=* ]] || continue
    key="${line%%=*}"
    val="${line#*=}"
    key="${key#"${key%%[![:space:]]*}"}"
    key="${key%"${key##*[![:space:]]}"}"
    [[ "$key" == GLOBE_* ]] || continue
    if [[ "$val" == \"*\" && "$val" == *\" ]]; then
      val="${val:1:${#val}-2}"
    elif [[ "$val" == \'*\' && "$val" == *\' ]]; then
      val="${val:1:${#val}-2}"
    fi
    export "$key=$val"
  done < "$file"
}

utm_env_name() {
  local env="${1:-pd}"
  if [[ ! "$env" =~ ^[a-z][a-z0-9]*$ ]]; then
    echo "环境名无效: $env" >&2
    return 1
  fi
  printf '%s\n' "$env"
}

utm_var() {
  local env="$1"
  local suffix="$2"
  local key="GLOBE_$(printf '%s' "$env" | tr '[:lower:]' '[:upper:]')_${suffix}"
  printf '%s\n' "${!key:-}"
}
