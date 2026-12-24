const translated = {
  es: {
    certificate: ["Registra el pago de tu certificado", "Tu solicitud de certificado fue aprobada", "Ya puedes registrar el pago de tu certificado por transferencia bancaria.", "Abre el enlace para consultar el importe, ver los datos bancarios y adjuntar el comprobante.", "Registrar pago por transferencia", "El enlace es personal y vence en 24 horas. El comprobante se enviará a revisión."],
    assessment: ["Acceso al Test Psicotécnico", "Registro de evaluación completado", "Lee las instrucciones, responde con sinceridad y completa todas las secciones del test.", "Evaluación", "Iniciar test psicotécnico", "Enlace válido hasta"],
    types: ["Empresarial", "Ministerial", "Internacional"],
  },
  en: {
    certificate: ["Register your certificate payment", "Your certificate request was approved", "You can now register payment for your certificate by bank transfer.", "Open your personal link to view the amount and bank details and upload your proof of payment.", "Register bank transfer payment", "This personal link expires in 24 hours. Your proof of payment will be reviewed."],
    assessment: ["Psychometric assessment access", "Assessment registration complete", "Read the instructions, answer honestly and complete all sections of the assessment.", "Assessment", "Start the psychometric assessment", "Link valid until"],
    types: ["Business", "Ministerial", "International"],
  },
  pt: {
    certificate: ["Registre o pagamento do seu certificado", "Sua solicitação de certificado foi aprovada", "Você já pode registrar o pagamento do certificado por transferência bancária.", "Abra seu link pessoal para consultar o valor e os dados bancários e anexar o comprovante.", "Registrar pagamento por transferência", "Este link pessoal expira em 24 horas. Seu comprovante será analisado."],
    assessment: ["Acesso ao teste psicotécnico", "Inscrição na avaliação concluída", "Leia as instruções, responda com sinceridade e conclua todas as seções do teste.", "Avaliação", "Iniciar teste psicotécnico", "Link válido até"],
    types: ["Empresarial", "Ministerial", "Internacional"],
  },
  fr: {
    certificate: ["Enregistrez le paiement de votre certificat", "Votre demande de certificat a été approuvée", "Vous pouvez maintenant enregistrer le paiement de votre certificat par virement bancaire.", "Ouvrez votre lien personnel pour consulter le montant et les coordonnées bancaires et joindre le justificatif.", "Enregistrer le paiement par virement", "Ce lien personnel expire dans 24 heures. Votre justificatif sera vérifié."],
    assessment: ["Accès au test psychotechnique", "Inscription à l’évaluation terminée", "Lisez les instructions, répondez avec sincérité et complétez toutes les sections du test.", "Évaluation", "Commencer le test psychotechnique", "Lien valable jusqu’au"],
    types: ["Entreprise", "Ministériel", "International"],
  },
  "zh-CN": {
    certificate: ["登记证书付款", "您的证书申请已获批准", "您现在可以登记银行转账支付的证书费用。", "请打开个人链接，查看金额及银行信息，并上传付款凭证。", "登记银行转账付款", "此个人链接在 24 小时后失效。付款凭证将接受审核。"],
    assessment: ["心理测评访问链接", "测评报名已完成", "请阅读说明，如实回答问题，并完成测评的全部部分。", "测评", "开始心理测评", "链接有效期至"],
    types: ["企业", "部级", "国际"],
  },
};

function requestLocale(value) {
  const tag = String(value || "").split(/[;,]/, 1)[0].trim().toLowerCase().replace(/_/g, "-");
  const base = tag.split("-", 1)[0];
  if (base === "zh") return "zh-CN";
  return Object.hasOwn(translated, base) ? base : "es";
}

function escapeHtml(value) {
  const characters = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, char => characters[char]);
}

function email({ language, url, subject, title, lines, action }) {
  const paragraphs = lines.map(line => `<p style="line-height:1.6;margin:0 0 14px;">${escapeHtml(line)}</p>`).join("");
  return {
    subject: `iDr.Mind | ${subject}`,
    text: [title, ...lines, `${action}: ${url}`].join("\n\n"),
    html: `<div lang="${language}" style="background:#eef3f8;padding:24px 12px;font-family:Arial,sans-serif;color:#203247;">
      <div style="max-width:600px;margin:auto;background:#fff;border:1px solid #dae4ee;border-radius:14px;">
        <div style="padding:24px;text-align:center;border-bottom:3px solid #1b527a;">
          <img src="https://res.cloudinary.com/dfq3tzlki/image/upload/v1760413741/1_qvykyo.png" width="160" alt="iDr.Mind" style="max-width:100%;height:auto;">
        </div>
        <div style="padding:28px;">
          <h1 style="font-size:24px;color:#123654;">${escapeHtml(title)}</h1>
          ${paragraphs}
          <a href="${escapeHtml(url)}" style="display:inline-block;background:#174578;padding:14px 22px;color:#fff;font-weight:bold;text-decoration:none;border-radius:8px;">${escapeHtml(action)}</a>
        </div>
      </div>
    </div>`,
  };
}

function certificatePaymentEmail(url, type, language) {
  const words = translated[language];
  const [subject, title, intro, details, action, expiry] = words.certificate;
  const typeIndex = ["cert_emp", "cert_mdt", "cert_int"].indexOf(type);
  const lines = [intro, words.types[typeIndex], details, expiry].filter(Boolean);
  return email({ language, url, subject, title, lines, action });
}

function assessmentAccessEmail({ url, courseName, number, expiresAt, language }) {
  const [subject, title, intro, assessment, action, expiry] = translated[language].assessment;
  const formattedDate = new Intl.DateTimeFormat(language === "es" ? "es-EC" : language, {
    timeZone: "America/Guayaquil", dateStyle: "long", timeStyle: "short",
  }).format(expiresAt);
  const lines = [courseName, intro, `${assessment} #${number}`, `${expiry}: ${formattedDate}`];
  return email({ language, url, subject, title, lines, action });
}

module.exports = { requestLocale, certificatePaymentEmail, assessmentAccessEmail };
