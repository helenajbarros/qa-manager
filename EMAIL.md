# E-mail no QA Manager (opcional)

O QA Manager pode mandar e-mail para duas coisas:

1. **Esqueci minha senha**: a pessoa informa o e-mail na tela de login e recebe um link para escolher uma nova senha. O link vale por 30 minutos e só funciona uma vez.
2. **Notificações**: quando alguém é atribuído a um bug ou mencionado, recebe também um e-mail (cada pessoa pode desligar em "Receber notificações por e-mail", no menu lateral).

**Sem as variáveis abaixo o e-mail fica desligado** e o sistema funciona como sempre: o sino continua, e a senha continua sendo redefinida pelo administrador.

## O que você precisa

Uma conta que envie e-mail por SMTP. Opções comuns: Gmail com "senha de app", SendGrid, Mailgun, Brevo ou o servidor de e-mail da própria instituição (pergunte ao time de TI, é o melhor caminho).

### Gmail (para começar)
1. Na conta Google que vai enviar, ative a verificação em duas etapas.
2. Em "Senhas de app", crie uma senha para "QA Manager". O Google mostra 16 letras: é a `SMTP_PASS`.
3. Use `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`.

Gmail tem limite diário de envios; serve para um time pequeno.

## Variáveis

| Variável | Exemplo | Para quê |
|---|---|---|
| `SMTP_HOST` | `smtp.gmail.com` | Servidor de e-mail |
| `SMTP_PORT` | `587` (ou `465`) | Porta |
| `SMTP_SECURE` | `true` só se a porta for 465 | Conexão segura direta |
| `SMTP_USER` | `qa@empresa.com` | Usuário |
| `SMTP_PASS` | (senha de app) | Senha. **Segredo** |
| `SMTP_FROM` | `QA Manager <qa@empresa.com>` | Remetente que aparece |
| `APP_PUBLIC_URL` | `https://helenajbarros.github.io/qa-manager` | Endereço do site, usado nos links dos e-mails |

Obrigatórias para ligar: `SMTP_HOST` e `SMTP_FROM`. Para o "Esqueci minha senha" funcionar, também `APP_PUBLIC_URL`.

### No Render (versão online)
Painel do serviço `qa-manager-api` → **Environment** → adicione as variáveis → o serviço reinicia sozinho.

### No Docker (versão local)
Crie ou edite o arquivo `.env` ao lado do `docker-compose.yml` e coloque as variáveis. Depois `docker compose up -d --build`.

**Nunca coloque a senha no GitHub nem em chat.** O `.env` não deve ir para o git.

## Como conferir que funcionou
1. Entre como administrador → **Usuários**. No topo aparece a faixa **E-mail**: "ligado (remetente: …)".
2. Clique em **Enviar e-mail de teste para mim** e veja se chegou (olhe o spam).
3. Saia, clique em **Esqueci minha senha** e teste com o seu e-mail.

## Como funciona, e cuidados
- A tela de "Esqueci minha senha" responde **igual** exista o e-mail ou não, para não revelar quem tem conta.
- No banco fica só o **hash** do código, nunca o código. Um pedido novo cancela os anteriores.
- Há limite de tentativas por IP (o mesmo do login).
- Trocar a senha **não encerra** sessões já abertas: elas continuam válidas até vencerem (8 horas).
- Se o servidor de e-mail cair, o QA Manager continua funcionando; só o e-mail deixa de sair (veja o log do servidor).
- Os e-mails de notificação dizem de forma curta o que aconteceu e trazem o link. Eles não repetem a descrição inteira do bug.
