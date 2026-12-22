#!/usr/bin/env bash
# Aplica las migraciones de supabase/migrations en Neon, traduciendo lo propio de Supabase Auth a Neon Auth.
# Uso: scripts/aplicar_migraciones_neon.sh [--desde NNNN] [--hasta NNNN]
#   Sin rango aplica el preámbulo y todas las migraciones; con rango, solo esos archivos. Todo va en una transacción.
#   La URL sale de NEON_DB_URL, de ~/.fpc/secretos/NEON_DB_URL o del Llavero (macOS) y llega a psql por variables de
#   entorno, nunca como argumento. psql corre en Docker (PSQL_IMAGEN, por defecto postgres:17); DOCKER_RED elige la red.
set -euo pipefail
cd "$(dirname "$0")/.."

DESDE=""
HASTA=""
while [ $# -gt 0 ]; do
  case "$1" in
    --desde) DESDE="${2:?falta el número}"; shift 2 ;;
    --hasta) HASTA="${2:?falta el número}"; shift 2 ;;
    *) echo "uso: $0 [--desde NNNN] [--hasta NNNN]" >&2; exit 2 ;;
  esac
done

if [ -z "${NEON_DB_URL:-}" ]; then
  if [ -r "$HOME/.fpc/secretos/NEON_DB_URL" ]; then
    NEON_DB_URL="$(cat "$HOME/.fpc/secretos/NEON_DB_URL")"
  elif command -v security >/dev/null 2>&1; then
    NEON_DB_URL="$(security find-generic-password -s fpc -a NEON_DB_URL -w)"
  else
    echo "falta NEON_DB_URL (variable de entorno o ~/.fpc/secretos/NEON_DB_URL)" >&2
    exit 1
  fi
fi
export NEON_DB_URL

eval "$(python3 - <<'PY'
import os
import shlex
from urllib.parse import parse_qsl, unquote, urlsplit

u = urlsplit(os.environ["NEON_DB_URL"])
q = dict(parse_qsl(u.query))
v = {
    "PGHOST": u.hostname,
    "PGPORT": str(u.port) if u.port else None,
    "PGUSER": unquote(u.username) if u.username else None,
    "PGPASSWORD": unquote(u.password) if u.password else None,
    "PGDATABASE": unquote(u.path.lstrip("/")) or None,
    "PGSSLMODE": q.get("sslmode"),
    "PGCHANNELBINDING": q.get("channel_binding"),
    "PGOPTIONS": q.get("options"),
}
for k, x in v.items():
    if x:
        print(f"export {k}={shlex.quote(x)}")
PY
)"
unset NEON_DB_URL

ENTORNO=()
for v in PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGCHANNELBINDING PGOPTIONS; do
  if [ -n "${!v:-}" ]; then ENTORNO+=(-e "$v"); fi
done
RED=()
if [ -n "${DOCKER_RED:-}" ]; then RED=(--network "$DOCKER_RED"); fi
IMAGEN="${PSQL_IMAGEN:-postgres:17}"

ARCHIVOS=()
for f in supabase/migrations/*.sql; do
  n="$(basename "$f" | cut -c1-4)"
  if [ -n "$DESDE" ] && [[ "$n" < "$DESDE" ]]; then continue; fi
  if [ -n "$HASTA" ] && [[ "$n" > "$HASTA" ]]; then continue; fi
  ARCHIVOS+=("$f")
done
if [ ${#ARCHIVOS[@]} -eq 0 ]; then
  echo "no hay migraciones en el rango" >&2
  exit 1
fi
printf 'aplicando %s\n' "${ARCHIVOS[@]}" >&2

{
  if [ -z "$DESDE$HASTA" ]; then cat neon/preambulo.sql; fi
  for f in "${ARCHIVOS[@]}"; do
    sed -e 's/ references auth\.users (id) on delete set null//' \
        -e 's/from auth\.users u where u\.id = auth\.uid() and u\.email_confirmed_at is not null/from neon_auth."user" u where u.id = auth.uid() and u."emailVerified"/' \
        -e "/notify pgrst/d" "$f"
  done
} | docker run --rm -i "${RED[@]}" "${ENTORNO[@]}" "$IMAGEN" psql -1 -v ON_ERROR_STOP=1 -q
