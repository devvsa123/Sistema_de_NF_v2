import "server-only";
import { createTransport, type Transporter } from "nodemailer";

/**
 * Envio de e-mail automático pela conta Gmail da ferramenta (SMTP com "senha de app" do Google).
 * Variáveis de ambiente (na Vercel):
 *   SMTP_USUARIO          conta Gmail que envia (ex.: nao.responda.depfmrj@gmail.com)
 *   SMTP_SENHA            senha de app de 16 letras gerada na conta Google (não é a senha da conta)
 *   EMAIL_RESPONDER_PARA  endereço que recebe as respostas (o e-mail do Depósito no Zimbra) — opcional
 *   EMAIL_REMETENTE_NOME  nome do remetente — opcional
 *   URL_FERRAMENTA        endereço da ferramenta para os links — opcional (padrão: o domínio de produção da Vercel)
 *   SMTP_HOST / SMTP_PORT outro servidor SMTP — opcional (padrão: smtp.gmail.com, porta 465 com TLS)
 * Sem SMTP_USUARIO/SMTP_SENHA, nada é enviado (a ferramenta funciona normalmente).
 */

export const emailConfigurado = () => !!(process.env.SMTP_USUARIO && process.env.SMTP_SENHA);

export function urlFerramenta() {
  const u = process.env.URL_FERRAMENTA || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://sistemadenf.vercel.app");
  return u.replace(/\/+$/, "");
}

let transporte: Transporter | null = null;
function smtp() {
  transporte ??= createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com", port: Number(process.env.SMTP_PORT) || 465, secure: (Number(process.env.SMTP_PORT) || 465) === 465,
    auth: { user: process.env.SMTP_USUARIO, pass: (process.env.SMTP_SENHA ?? "").replace(/\s/g, "") },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  return transporte;
}

export async function enviarEmail(m: { para: string[]; assunto: string; html: string; texto: string }) {
  if (!emailConfigurado()) throw new Error("O envio de e-mail não está configurado (SMTP_USUARIO e SMTP_SENHA).");
  const nome = process.env.EMAIL_REMETENTE_NOME || "Ferramenta de Gestão de NF – DepFMRJ";
  await smtp().sendMail({
    from: { name: nome, address: process.env.SMTP_USUARIO! },
    to: m.para,
    replyTo: process.env.EMAIL_RESPONDER_PARA || undefined,
    subject: m.assunto,
    text: m.texto,
    html: m.html,
    headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" }, // e-mail automático: sem respostas automáticas (férias etc.)
  });
}

/** E-mail válido o bastante para enviar (evita lixo digitado no cadastro). */
export const emailValido = (e: string | null | undefined) => !!e && /^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[a-z]{2,}$/i.test(e.trim());
/** Um ou mais e-mails num campo (separados por vírgula, ponto e vírgula ou espaço). */
export const separarEmails = (t: string | null | undefined) => (t ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
