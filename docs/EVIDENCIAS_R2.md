# Evidências por link (Cloudflare R2)

Para o dev e o time abrirem o print e o HAR sem estar na sua máquina, e sem encher o ClickUp nem o banco do QA Manager.
O robô sobe o arquivo para o R2 e coloca só o **link** no bug. Sem estas configurações nada muda.

## Passo a passo
1. Crie uma conta em cloudflare.com (plano gratuito) e abra **R2 Object Storage**. O R2 pede um cartão para ativar, mas o uso dentro da cota gratuita (10 GB) não é cobrado.
2. **Create bucket**: nome `qa-evidencias` (ou outro).
3. No bucket → **Settings → Public access** → habilite o domínio **r2.dev** e copie o endereço (`https://pub-xxxx.r2.dev`). Esse é o `R2_PUBLIC_URL`.
4. Na página principal do R2, copie o **Account ID** (`R2_ACCOUNT_ID`).
5. **Manage API tokens → Create API token** com permissão **Object Read & Write** só nesse bucket. Copie o **Access Key ID** e o **Secret Access Key** (o segredo só aparece uma vez).
6. No `.env` (ao lado do `docker-compose.yml`) preencha `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` e rode `docker compose up --build`.
7. No Autopilot → Avançado → Enviar ao QA Manager → **Testar armazenamento**. Deve aparecer "Armazenamento funcionando".

Nunca cole as chaves no chat nem em arquivo que vá para o git.

## Como funciona
- Print: comprimido (WebP, largura máx. 1600) quando possível. HAR e imagem de comparação visual sobem também. **Vídeo continua só local.**
- Os arquivos têm nome aleatório; quem tem o link abre, quem não tem não adivinha. Mesmo assim, o print pode mostrar dados do sistema testado: use em homologação.
- **Limpeza:** bug FECHADO no QA Manager há mais de 5 dias (`EVIDENCE_KEEP_DAYS_AFTER_CLOSE`) perde print e HAR do R2, e o link no texto do bug vira "(evidência removida em …)". Se o bug for reaberto antes do prazo, a contagem zera. A limpeza roda a cada envio ao QA Manager e no botão **Limpar evidências antigas**.
- Bug reaberto depois da limpeza ganha evidências novas no próximo reteste.
