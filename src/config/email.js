/**
 * Email Service with Resend
 */
const { config } = require('./env');

let resend = null;

async function getResend() {
  if (!resend && config.resend.apiKey) {
    const { Resend } = require('resend');
    resend = new Resend(config.resend.apiKey);
  }
  return resend;
}

async function sendEmail({ to, subject, html, text }) {
  const r = await getResend();
  if (!r) { console.warn('Email not sent - Resend not configured'); return null; }
  try {
    return await r.emails.send({ from: 'PriceFlow <noreply@priceflow.io>', to, subject, html, text });
  } catch (error) { console.error('Email error:', error.message); return null; }
}

async function sendWelcomeEmail(email, name) {
  return sendEmail({
    to: email,
    subject: 'Bienvenue sur PriceFlow ! 🚀',
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
      <h1 style="color:#6366f1;">Bienvenue ${name} ! 🎉</h1>
      <p>Merci de rejoindre PriceFlow. Votre essai gratuit de 14 jours commence maintenant.</p>
      <a href="${config.frontendUrl}/dashboard" style="display:inline-block;background:#6366f1;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;">Accéder au dashboard</a>
    </div>`
  });
}

async function sendPasswordResetEmail(email, resetToken) {
  const resetUrl = `${config.frontendUrl}/reset-password?token=${resetToken}`;
  return sendEmail({
    to: email,
    subject: 'Réinitialisez votre mot de passe PriceFlow',
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
      <h1 style="color:#6366f1;">Réinitialisation du mot de passe</h1>
      <p>Cliquez sur le bouton ci-dessous (valide 1 heure):</p>
      <a href="${resetUrl}" style="display:inline-block;background:#6366f1;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;">Réinitialiser</a>
    </div>`
  });
}

async function sendAlertEmail(email, alert) {
  const colors = { critical: '#ef4444', warning: '#f59e0b', info: '#3b82f6' };
  return sendEmail({
    to: email,
    subject: `[PriceFlow] ${alert.severity.toUpperCase()}: ${alert.message.substring(0, 50)}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
      <div style="background:${colors[alert.severity] || '#6366f1'};color:white;padding:16px;border-radius:8px 8px 0 0;">
        <h2 style="margin:0;">⚠️ Alerte ${alert.severity}</h2>
      </div>
      <div style="border:1px solid #e5e7eb;border-top:none;padding:24px;border-radius:0 0 8px 8px;">
        <p style="font-size:18px;">${alert.message}</p>
        <a href="${config.frontendUrl}/alerts/${alert.id}" style="display:inline-block;background:#6366f1;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;">Voir les détails</a>
      </div>
    </div>`
  });
}

module.exports = { sendEmail, sendWelcomeEmail, sendPasswordResetEmail, sendAlertEmail };
