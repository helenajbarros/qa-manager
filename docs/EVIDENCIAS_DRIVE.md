# Evidências por link no Google Drive (sem cartão)

O robô sobe o print e o HAR para uma pasta do Google Drive de uma conta só dele e coloca só o **link** no bug.
Nem o ClickUp nem o banco do QA Manager guardam o arquivo. Sem estas configurações nada muda.

## Passo a passo (uns 10 minutos)
1. Use a conta Google do robô: **`qaautopilot73@gmail.com`** (já está no script como `CONTA_DO_ROBO`). Entre nela numa **janela anônima** do Chrome, para não misturar com a sua conta pessoal.
2. Abra **script.google.com** → **Novo projeto**.
3. Apague o código que vier e **cole todo o conteúdo do arquivo `drive-uploader.gs`**.
4. Na linha `const SEGREDO = "..."`, troque pelo seu segredo: uma frase **longa** (12+ caracteres) que só você sabe. Anote, pois vai no `.env` também.
5. **Implantar → Nova implantação → Tipo: App da Web.** Em *Executar como*: **Eu**. Em *Quem tem acesso*: **Qualquer pessoa**. Clique em Implantar e **autorize** (o Google avisa que o app não foi verificado: *Avançado → Acessar … (não seguro)* é o normal para um script seu).
6. Copie o **URL do app da Web** (começa com `https://script.google.com/macros/s/…/exec`).
7. No `.env` do Autopilot (ao lado do `docker-compose.yml`):
   ```
   DRIVE_UPLOAD_URL=https://script.google.com/macros/s/....../exec
   DRIVE_UPLOAD_SECRET=a-sua-frase-secreta
   ```
8. `docker compose up --build`. No Autopilot → Avançado → Enviar ao QA Manager → **Testar armazenamento**.

Nunca cole o segredo no chat nem no git.

## Como funciona
- O script cria a pasta **QA-Autopilot-Evidencias** no Drive do robô e deixa cada arquivo com "qualquer pessoa com o link pode ver". O link é longo e não adivinhável.
- Print comprimido (WebP) quando possível; HAR e imagem de comparação sobem também. **Vídeo continua só local.**
- **Limpeza:** bug FECHADO no QA Manager há mais de 5 dias (`EVIDENCE_KEEP_DAYS_AFTER_CLOSE`) tem print e HAR movidos para a lixeira do Drive do robô, e o link no texto do bug vira "(evidência removida em …)". Reabriu antes do prazo? A contagem zera. A limpeza roda a cada envio ao QA Manager e no botão **Limpar evidências antigas**.
- O script só apaga arquivos que estão na pasta do robô.
- O script confere que está rodando na conta `qaautopilot73@gmail.com`; se for implantado em outra conta, recusa o envio (erro "conta errada" no Testar armazenamento).
- Espaço: 15 GB da conta do robô (a lixeira do Drive também conta até esvaziar; esvazie de vez em quando).
- Se mudar o código do script, é preciso **Gerenciar implantações → editar → nova versão** para valer.
