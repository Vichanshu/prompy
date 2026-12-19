/**
 * The three staff emails. Plain, short, and the same shape every time. Values
 * that come from people (a name) are escaped; links are built by the caller
 * from the configured admin address, never from a request header.
 */
import { OTP } from "./policy";

export type Mail = { subject: string; text: string; html: string };

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

const wrap = (body: string) =>
  `<div style="font-family:Arial,sans-serif;color:#191e12;line-height:1.5">${body}<p style="font-size:13px;color:#5b6150">Prompy Admin</p></div>`;

const button = (url: string, label: string) =>
  `<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#191e12;color:#f3f1ec;padding:10px 18px;border-radius:999px;text-decoration:none">${escapeHtml(label)}</a></p>`;

export function codeEmail(input: { code: string }): Mail {
  const { code } = input;
  return {
    subject: `Your Prompy Admin sign-in code: ${code}`,
    text: `Your sign-in code is ${code}.\n\nIt works once and expires in ${OTP.minutes} minutes. Prompy staff never ask for it. If you did not just try to sign in, someone may know your password: change it and tell the superadmin.`,
    html: wrap(
      `<p>Your sign-in code is</p><p style="font-size:28px;letter-spacing:6px;font-family:monospace"><strong>${escapeHtml(code)}</strong></p><p style="font-size:13px;color:#5b6150">It works once and expires in ${OTP.minutes} minutes. Prompy staff never ask for it. If you did not just try to sign in, someone may know your password: change it and tell the superadmin.</p>`,
    ),
  };
}

export function inviteEmail(input: { name: string; roleLabel: string; url: string; hours: number }): Mail {
  const { name, roleLabel, url, hours } = input;
  return {
    subject: "You have been invited to the Prompy admin website",
    text: `Hi ${name},\n\nYou have been invited to the Prompy admin website as ${roleLabel}. Choose a password here:\n${url}\n\nThe link works once and expires in ${hours} hours. After that you sign in with your email, your password and a code we email you.\n\nIf you did not expect this, ignore it.`,
    html: wrap(
      `<p>Hi ${escapeHtml(name)},</p><p>You have been invited to the Prompy admin website as <strong>${escapeHtml(roleLabel)}</strong>.</p>${button(url, "Choose your password")}<p style="font-size:13px;color:#5b6150">The link works once and expires in ${hours} hours. After that you sign in with your email, your password and a code we email you. If you did not expect this, ignore it.</p>`,
    ),
  };
}

export function resetEmail(input: { name: string; url: string; minutes: number }): Mail {
  const { name, url, minutes } = input;
  return {
    subject: "Reset your Prompy Admin password",
    text: `Hi ${name},\n\nSomeone asked to reset your admin password. Choose a new one here:\n${url}\n\nThe link works once and expires in ${minutes} minutes. Signing in still needs a code we email you. If this was not you, ignore this email.`,
    html: wrap(
      `<p>Hi ${escapeHtml(name)},</p><p>Someone asked to reset your admin password.</p>${button(url, "Choose a new password")}<p style="font-size:13px;color:#5b6150">The link works once and expires in ${minutes} minutes. Signing in still needs a code we email you. If this was not you, ignore this email.</p>`,
    ),
  };
}

export function lockoutEmail(input: { name: string; whenText: string; url: string }): Mail {
  const { name, whenText, url } = input;
  return {
    subject: "A Prompy admin login was locked",
    text: `The login for ${name} was locked at ${whenText} after repeated wrong passwords.\n\nIt unlocks by itself after a while. Open the Security page to see recent sign-in activity:\n${url}\n\nIf this was not them, a password may be being guessed.`,
    html: wrap(
      `<p>The login for <strong>${escapeHtml(name)}</strong> was locked at ${escapeHtml(whenText)} after repeated wrong passwords.</p><p>It unlocks by itself after a while. If this was not them, a password may be being guessed.</p>${button(url, "Open the Security page")}`,
    ),
  };
}

