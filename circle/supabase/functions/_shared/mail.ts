// Envoi de mails via Brevo (ex-Sendinblue, entreprise française)
// Secrets : BREVO_API_KEY, MAIL_FROM (adresse validée dans Brevo), SITE_URL (lien de ta plateforme)
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export const siteUrl = (hash = "") => (Deno.env.get("SITE_URL") || "").replace(/\/$/, "") + (hash ? "/#/" + hash : "");

/** Adresse mail + prénom d'une membre, ou null si elle a coupé les notifications */
export async function recipient(admin: SupabaseClient, userId: string | null) {
  if (!userId) return null;
  const { data: p } = await admin.from("profiles").select("prenom, email_notifs").eq("id", userId).single();
  if (p && p.email_notifs === false) return null;
  const { data } = await admin.auth.admin.getUserById(userId);
  return data?.user?.email ? { email: data.user.email, prenom: p?.prenom || "" } : null;
}

export async function hostRecipient(admin: SupabaseClient) {
  const { data } = await admin.from("profiles").select("id").eq("role", "host").limit(1).single();
  return recipient(admin, data?.id ?? null);
}

/** Mail simple aux couleurs du Cercle. Ne bloque jamais : une erreur d'envoi est seulement loguée. */
export async function sendMail(to: { email: string; prenom: string }, subject: string, intro: string, quote: string, cta: { label: string; url: string }) {
  const key = Deno.env.get("BREVO_API_KEY");
  if (!key) { console.warn("BREVO_API_KEY manquante : mail non envoyé"); return; }
  const html = `<div style="font-family:Arial,sans-serif;background:#F2EDE4;padding:28px">
    <div style="max-width:520px;margin:auto;background:#fff;border-radius:16px;padding:26px;color:#241F1B">
      <div style="font-family:Georgia,serif;font-size:22px;color:#3D1620;margin-bottom:14px">Le Cercle</div>
      <p style="font-size:15px;line-height:1.6">Hello ${esc(to.prenom)},<br>${esc(intro)}</p>
      <div style="border-left:3px solid #C98A9A;background:#F6E3DF;padding:12px 14px;border-radius:8px;font-size:14px;line-height:1.6;white-space:pre-wrap">${esc(quote.slice(0, 1200))}</div>
      <p style="margin:22px 0"><a href="${esc(cta.url)}" style="background:#6B2737;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:bold">${esc(cta.label)}</a></p>
      <p style="font-size:11px;color:#888">Tu reçois ce mail car tu es membre du Cercle. Tu peux couper les notifications dans « Mon profil ».</p>
    </div></div>`;
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Le Cercle", email: Deno.env.get("MAIL_FROM") },
        to: [{ email: to.email, name: to.prenom }],
        subject, htmlContent: html,
      }),
    });
    if (!r.ok) console.error("Brevo", r.status, await r.text());
  } catch (e) { console.error("Brevo", e); }
}
