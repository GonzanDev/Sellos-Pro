/**
 * ==============================================================================
 * 📧 MÓDULO DE ENVÍO DE CORREOS (Brevo + SendGrid)
 * ==============================================================================
 *
 * Abstrae el proveedor de email. El resto del servidor arma el mensaje
 * (destinatarios, asunto, HTML, adjuntos) y llama a `sendEmail(msg)`.
 *
 * Variables de entorno:
 * - BREVO_API_KEY     → API key de Brevo (proveedor principal).
 * - SENDGRID_API_KEY  → API key de SendGrid (respaldo, se mantiene hasta validar Brevo).
 * - EMAIL_PROVIDER    → "brevo" | "sendgrid". Por defecto: brevo si hay BREVO_API_KEY.
 * - EMAIL_FALLBACK    → "false" desactiva el reintento con el otro proveedor.
 *
 * Formato del mensaje (el mismo que ya usaba SendGrid):
 * { to: string | string[], from: { email, name }, subject, html,
 *   attachments?: [{ content (base64), filename, type }] }
 */

import sgMail from "@sendgrid/mail"; // SDK de SendGrid (respaldo).

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

const PROVIDER_NAMES = { brevo: "Brevo", sendgrid: "SendGrid" };

// Indica si un proveedor tiene su API key cargada.
function isProviderConfigured(provider) {
  if (provider === "brevo") return Boolean(process.env.BREVO_API_KEY);
  if (provider === "sendgrid") return Boolean(process.env.SENDGRID_API_KEY);
  return false;
}

// Devuelve true si al menos un proveedor está configurado.
export function isEmailConfigured() {
  return isProviderConfigured("brevo") || isProviderConfigured("sendgrid");
}

// Determina el proveedor principal según EMAIL_PROVIDER o las claves disponibles.
function getPrimaryProvider() {
  const configured = String(process.env.EMAIL_PROVIDER || "")
    .trim()
    .toLowerCase();
  if (configured === "brevo" || configured === "sendgrid") return configured;
  return isProviderConfigured("brevo") ? "brevo" : "sendgrid";
}

// --- Envío con SendGrid (lógica original) ---
async function sendViaSendGrid(msg) {
  sgMail.setApiKey(process.env.SENDGRID_API_KEY);
  try {
    await sgMail.send(msg);
  } catch (error) {
    // Si SendGrid devuelve un error detallado, lo adjuntamos al mensaje.
    if (error.response) {
      error.message = `${error.message} ${JSON.stringify(error.response.body)}`;
    }
    throw error;
  }
}

// --- Envío con Brevo (API transaccional v3, usando fetch nativo de Node 18+) ---
async function sendViaBrevo(msg) {
  const recipients = (Array.isArray(msg.to) ? msg.to : [msg.to])
    .filter(Boolean)
    .map((email) => ({ email }));

  const body = {
    sender: { email: msg.from.email, name: msg.from.name },
    to: recipients,
    subject: msg.subject,
    htmlContent: msg.html,
  };

  // Brevo usa "attachment" con { content (base64), name }.
  if (msg.attachments && msg.attachments.length > 0) {
    body.attachment = msg.attachments.map((file) => ({
      content: file.content,
      name: file.filename,
    }));
  }

  const response = await fetch(BREVO_ENDPOINT, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": process.env.BREVO_API_KEY,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Brevo respondió ${response.status}: ${errorBody}`);
  }
}

const senders = { brevo: sendViaBrevo, sendgrid: sendViaSendGrid };

/**
 * Envía un correo con el proveedor principal y, si falla, reintenta con el otro
 * (siempre que esté configurado y EMAIL_FALLBACK no sea "false").
 *
 * @param {object} msg - Mensaje en formato neutro (ver cabecera del archivo).
 * @param {object} [options]
 * @param {string} [options.provider] - Fuerza "brevo" o "sendgrid" (útil para pruebas).
 * @returns {Promise<string>} El proveedor que realizó el envío.
 * @throws Si ningún proveedor pudo enviar el correo.
 */
export async function sendEmail(msg, { provider } = {}) {
  const forced = provider && senders[provider] ? provider : null;
  const primary = forced || getPrimaryProvider();
  const secondary = primary === "brevo" ? "sendgrid" : "brevo";

  const order = [primary];
  // Si se forzó un proveedor (pruebas), no se usa fallback.
  const fallbackEnabled =
    !forced && String(process.env.EMAIL_FALLBACK).toLowerCase() !== "false";
  if (fallbackEnabled && isProviderConfigured(secondary)) order.push(secondary);

  let lastError;
  for (const current of order) {
    if (!isProviderConfigured(current)) {
      lastError = new Error(
        `${PROVIDER_NAMES[current]} no está configurado (falta su API key).`
      );
      console.error(`❌ ${lastError.message}`);
      continue;
    }
    try {
      await senders[current](msg);
      console.log(
        `✅ Correo "${msg.subject}" enviado via ${PROVIDER_NAMES[current]}.`
      );
      return current;
    } catch (error) {
      lastError = error;
      console.error(
        `❌ Error al enviar correo con ${PROVIDER_NAMES[current]}:`,
        error.message
      );
      if (current !== order[order.length - 1]) {
        console.warn(
          `⚠️ ${PROVIDER_NAMES[current]} falló, reintentando con ${
            PROVIDER_NAMES[order[order.length - 1]]
          }.`
        );
      }
    }
  }

  throw lastError;
}
