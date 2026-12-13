import nodemailer from 'nodemailer';
import { config } from './config.js';

const transport = nodemailer.createTransport(config.SMTP_URL);

export async function sendMail(to: string, subject: string, text: string) {
  try {
    await transport.sendMail({ from: config.MAIL_FROM, to, subject, text });
  } catch (e) {
    // Mail must never break the request path; log for ops.
    console.warn('[mail] failed to send', subject, 'to', to, (e as Error).message);
    if (config.NODE_ENV !== 'production') console.info(`[mail:dev] ${subject}\n${text}`);
  }
}
