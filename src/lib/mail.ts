/**
 * Mail versturen via SMTP (mailbox van de klant), Brevo of Formspark, afhankelijk van site.form.provider.
 * Alle verbindingen zijn versleuteld: SMTP via TLS (poort 465) of STARTTLS (587), Brevo en Formspark via HTTPS.
 */
import { WorkerMailer } from 'worker-mailer';
import { site } from '../site.config';

export type Mail = {
  subject: string;
  html: string;
  text: string;
  replyTo: { email: string; name: string };
  /** Ingevulde velden (label → waarde), voor diensten die zelf de mail opmaken (Formspark) */
  velden: Record<string, string>;
};

export type MailSecrets = { SMTP_PASSWORD?: string; BREVO_API_KEY?: string };

export class MailConfigError extends Error {}

export async function sendMail(mail: Mail, secrets: MailSecrets): Promise<void> {
  const { form } = site;

  if (form.provider === 'smtp') {
    if (!secrets.SMTP_PASSWORD) throw new MailConfigError('SMTP_PASSWORD ontbreekt');
    const secure = form.smtp.port === 465;
    await WorkerMailer.send(
      {
        host: form.smtp.host,
        port: form.smtp.port,
        secure,
        startTls: !secure,
        credentials: { username: form.smtp.username, password: secrets.SMTP_PASSWORD },
        authType: ['plain', 'login'],
        socketTimeoutMs: 15000,
        responseTimeoutMs: 15000,
      },
      {
        from: form.from,
        to: { email: form.to, name: site.name },
        reply: mail.replyTo,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      },
    );
    return;
  }

  if (form.provider === 'formspark') {
    if (!form.formspark.formId) throw new MailConfigError('Formspark-ID ontbreekt in site.config.ts');
    const res = await fetch(`https://submit-form.com/${form.formspark.formId}`, {
      method: 'POST',
      // Formspark controleert de toegelaten domeinen aan de hand van Origin
      headers: { 'content-type': 'application/json', accept: 'application/json', origin: site.url },
      body: JSON.stringify({
        ...mail.velden,
        _language: 'nl',
        _email: {
          subject: mail.subject,
          from: site.name,
          replyto: mail.replyTo.email,
          // STANDAARD, niet weghalen: geen titel met Formspark-logo, geen knop naar het dashboard en geen voettekst.
          // De klant heeft niets aan verwijzingen naar Formspark. ('false' als tekst, zoals in hun documentatie)
          template: { title: 'false', button: 'false', footer: 'false' },
        },
      }),
    });
    if (!res.ok) throw new Error(`Formspark ${res.status}: ${await res.text()}`);
    return;
  }

  if (!secrets.BREVO_API_KEY) throw new MailConfigError('BREVO_API_KEY ontbreekt');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': secrets.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: form.from,
      to: [{ email: form.to, name: site.name }],
      replyTo: mail.replyTo,
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
    }),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text()}`);
}
