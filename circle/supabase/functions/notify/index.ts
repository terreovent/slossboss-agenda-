// =====================================================================
//  NOTIFY : mails déclenchés par la fondatrice
//   - type "comment"  : elle a répondu sous le post d'une membre → mail à la membre
//   - type "reply_dm" : elle répond à une question que le double lui a transmise → message + mail
//  Déploiement : supabase functions deploy notify
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import { recipient, sendMail, siteUrl } from "../_shared/mail.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Non connectée" }, 401);
    const { data: me } = await admin.from("profiles").select("prenom, role").eq("id", user.id).single();
    if (me?.role !== "host") return json({ error: "Réservé à la fondatrice" }, 403);

    const body = await req.json();

    // On relit tout en base : le navigateur ne choisit ni le destinataire ni le contenu du mail
    if (body.type === "comment") {
      const { data: c } = await admin.from("comments").select("post_id, author_id, contenu").eq("id", body.comment_id).single();
      if (!c || c.author_id !== user.id) return json({ error: "Commentaire introuvable" }, 404);
      const { data: post } = await admin.from("posts").select("author_id, titre").eq("id", c.post_id).single();
      if (post && post.author_id !== user.id) {
        const to = await recipient(admin, post.author_id);
        if (to) await sendMail(to, `${me.prenom} t'a répondu dans le Cercle`, `${me.prenom} a répondu à ton post${post.titre ? " « " + post.titre + " »" : ""} :`, c.contenu, { label: "Voir la conversation", url: siteUrl("post/" + c.post_id) });
      }
      return json({ ok: true });
    }

    if (body.type === "reply_dm") {
      const text = String(body.text || "").trim();
      if (!text || text.length > 4000) return json({ error: "Réponse vide ou trop longue" }, 400);
      const { data: esc } = await admin.from("escalations").select("*").eq("id", body.escalation_id).single();
      if (!esc) return json({ error: "Question introuvable" }, 404);
      await admin.from("bot_messages").insert({ user_id: esc.user_id, role: "assistant", from_host: true, contenu: text });
      await admin.from("escalations").update({ resolved: true }).eq("id", esc.id);
      const to = await recipient(admin, esc.user_id);
      if (to) await sendMail(to, `${me.prenom} a répondu à ta question`, `Tu avais demandé : « ${esc.question.slice(0, 200)} ». ${me.prenom} te répond en personne :`, text, { label: "Ouvrir la conversation", url: siteUrl("double") });
      return json({ ok: true });
    }

    return json({ error: "Type inconnu" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Envoi impossible, réessaie." }, 500);
  }
});

