/**
 * QA Autopilot — receptor de evidências no Google Drive.
 * Cole este código em script.google.com (logada na conta do ROBÔ, qaautopilot73@gmail.com), troque SEGREDO abaixo por uma frase longa sua
 * e implante como "App da Web" (Executar como: Eu; Quem tem acesso: Qualquer pessoa). Guia: docs/EVIDENCIAS_DRIVE.md
 */
const SEGREDO = "TROQUE-POR-UMA-FRASE-LONGA-E-SECRETA";
// Conta do robô: o script só funciona se estiver implantado nesta conta (evita gravar evidência no seu Drive pessoal por engano).
const CONTA_DO_ROBO = "qaautopilot73@gmail.com";
const PASTA = "QA-Autopilot-Evidencias";

function pasta_() {
  const it = DriveApp.getFoldersByName(PASTA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PASTA);
}
function resp_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    if (!b.secret || b.secret !== SEGREDO) return resp_({ ok: false, error: "segredo inválido" });
    const dono = String(Session.getEffectiveUser().getEmail() || "").toLowerCase();
    if (dono !== CONTA_DO_ROBO.toLowerCase()) return resp_({ ok: false, error: "script implantado na conta errada (" + dono + ")" });
    if (b.action === "put") {
      const blob = Utilities.newBlob(Utilities.base64Decode(b.data), b.mime || "application/octet-stream", b.name || "evidencia");
      const file = pasta_().createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      return resp_({ ok: true, id: file.getId() });
    }
    if (b.action === "delete") {
      const f = DriveApp.getFileById(b.id);
      // só apaga o que está na pasta do robô
      const pais = f.getParents();
      let dentro = false;
      while (pais.hasNext()) if (pais.next().getName() === PASTA) dentro = true;
      if (!dentro) return resp_({ ok: false, error: "arquivo fora da pasta do robô" });
      f.setTrashed(true);
      return resp_({ ok: true });
    }
    return resp_({ ok: false, error: "ação desconhecida" });
  } catch (err) {
    return resp_({ ok: false, error: String(err) });
  }
}
