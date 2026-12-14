#!/bin/sh
# Sobe o backend: prepara o banco (migrations ou, se ainda não existirem, db push) e inicia a API.
set -e

has_migrations() {
  [ -d prisma/migrations ] && [ -n "$(ls prisma/migrations 2>/dev/null | grep -v migration_lock | head -1)" ]
}

if has_migrations; then
  echo "[db] aplicando migrations..."
  if out=$(npx prisma migrate deploy 2>&1); then
    echo "$out"
  else
    echo "$out"
    # Banco criado antes das migrations (via db push): marca a inicial como já aplicada e segue.
    if echo "$out" | grep -q "P3005"; then
      first=$(ls prisma/migrations | grep -v migration_lock | sort | head -1)
      echo "[db] banco existente sem histórico: marcando '$first' como aplicada..."
      npx prisma migrate resolve --applied "$first"
      npx prisma migrate deploy
    else
      exit 1
    fi
  fi
else
  # Sem --accept-data-loss: se uma mudança de schema puder apagar dados, o comando para e avisa.
  echo "[db] sem migrations: usando prisma db push (rode 'sh scripts/make-baseline.sh' para criar as migrations)"
  npx prisma db push
fi

npx tsx prisma/seed.ts
exec npx tsx src/index.ts
