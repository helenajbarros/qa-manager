# Imagem oficial do Playwright: Node 20 + Chromium + libs do sistema.
# A tag (v1.62.0) precisa bater EXATAMENTE com a versão do "playwright" no package.json.
FROM mcr.microsoft.com/playwright:v1.62.0-jammy
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npx prisma generate
EXPOSE 3333
# Prepara o banco (migrations, ou db push se ainda não houver migrations), garante o admin e sobe a API.
CMD ["sh", "scripts/start.sh"]
