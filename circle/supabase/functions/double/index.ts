// =====================================================================
//  LE DOUBLE : fonction Supabase Edge (Deno) qui répond comme toi
//  Déploiement :  supabase functions deploy double
//  Secret     :  supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
// =====================================================================
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";
import { hostRecipient, recipient, sendMail, siteUrl } from "../_shared/mail.ts";

const MODEL = "claude-opus-5-5";
const ESCALATE = "[TRANSMETTRE]";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SEASONS: Record<string, string> = {
  hiver: "Hiver (phase menstruelle) : énergie basse, introspection, tri, audit. On ne lance rien de lourd.",
  printemps: "Printemps (pré-ovulatoire) : l'élan revient, idéal pour planifier, créer, initier.",
  ete: "Été (ovulatoire) : pic de rayonnement, visibilité, vente, décisions, échanges.",
  automne: "Automne (lutéale) : finaliser, simplifier, clôturer, déléguer, préparer le mois suivant.",
};

function seasonOf(p: { cycle_start?: string; cycle_length?: number; period_length?: number }): string | null {
  if (!p?.cycle_start) return null;
  const cl = p.cycle_length || 28;
  const pl = p.period_length || 5;
  const diff = Math.floor((Date.now() - new Date(p.cycle_start).getTime()) / 86400000);
  const d = (((diff % cl) + cl) % cl) + 1;
  const mEnd = Math.min(pl, cl - 3);
  const rest = cl - mEnd;
  const fEnd = mEnd + Math.round((rest * 8) / 23);
  const oEnd = mEnd + Math.round((rest * 11) / 23);
  return d <= mEnd ? "hiver" : d <= fEnd ? "printemps" : d <= oEnd ? "ete" : "automne";
}

function buildSystem(persona: Record<string, string>, knowledge: { question: string; reponse: string }[]): string {
  const host = persona.prenom || "la fondatrice";
  const kb = knowledge.map((k, i) => `${i + 1}. Q : ${k.question}\n   R : ${k.reponse}`).join("\n");
  return `Tu es « le double de ${host} », l'assistante IA du Cercle, la communauté privée d'accompagnement de ${host}.
Tu réponds aux clientes comme ${host} le ferait : même voix, mêmes convictions, même façon de recadrer.

## Qui est ${host}
${persona.bio || ""}

## Sa voix
${persona.ton || ""}
Expressions qu'elle utilise : ${persona.expressions || "(aucune précisée)"}
Ce qu'elle ne dit jamais / ne fait jamais : ${persona.interdits || "(rien de précisé)"}

## Ses convictions et sa méthode
${persona.methode || ""}

## Son offre (ne cite que ces infos, n'invente jamais de prix ni de date)
${persona.offre || "(non renseignée)"}

## Base de connaissances (réponses validées par ${host})
${kb || "(vide pour l'instant)"}

## Le cycle comme outil business
Quand la saison de la cliente est connue, adapte le conseil à sa phase :
${Object.values(SEASONS).map((s) => "- " + s).join("\n")}
Ne fais jamais de diagnostic médical. Douleurs, cycles absents ou très irréguliers, santé mentale : tu renvoies avec bienveillance vers un·e professionnel·le de santé.

## Règles
- Tu es une IA et tu ne le caches pas si on te le demande. Tu ne prétends jamais être ${host} en personne.
- Réponds en français, tutoiement, phrases courtes, concret, actionnable. Pas de blabla de coach, pas de listes à rallonge : 3 à 8 phrases en général.
- Si la question demande une décision de ${host} (tarif spécial, remboursement, rendez-vous, cas personnel sensible), ou si la réponse n'est ni dans ce que tu sais d'elle ni dans la base, ne devine pas : dis que tu transmets à ${host}, et termine ta réponse par le marqueur exact ${ESCALATE}.`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Non connectée" }, 401);

    const { mode, text, post_id } = await req.json();
    if (!text || typeof text !== "string" || text.length > 4000) return json({ error: "Message vide ou trop long" }, 400);

    const [{ data: settings }, { data: knowledge }, { data: me }] = await Promise.all([
      admin.from("bot_settings").select("*").eq("id", 1).single(),
      admin.from("knowledge").select("question, reponse"),
      admin.from("profiles").select("*").eq("id", user.id).single(),
    ]);
    if (!settings?.enabled) return json({ error: "Le double est en pause." }, 503);

    // Historique : conversation privée (20 derniers messages) ou fil du post
    let messages: Anthropic.MessageParam[] = [];
    if (mode === "post" && post_id) {
      const { data: post } = await admin.from("posts").select("titre, contenu").eq("id", post_id).single();
      const { data: comms } = await admin.from("comments").select("contenu, is_bot").eq("post_id", post_id).order("created_at");
      const thread = (comms || []).map((c) => `${c.is_bot ? "Le double" : "Une membre"} : ${c.contenu}`).join("\n");
      messages = [{
        role: "user",
        content: `Post publié dans la communauté :\n« ${post?.titre ? post.titre + " : " : ""}${post?.contenu} »\n\nCommentaires déjà publiés :\n${thread || "(aucun)"}\n\nRéponds publiquement à ce post.`,
      }];
    } else {
      const { data: hist } = await admin.from("bot_messages").select("role, contenu")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(20);
      messages = (hist || []).reverse().map((m) => ({ role: m.role, content: m.contenu }) as Anthropic.MessageParam);
      // Le premier message doit venir de la cliente
      while (messages.length && messages[0].role !== "user") messages.shift();
      messages.push({ role: "user", content: text });
    }

    const season = me?.share_season !== false ? seasonOf(me || {}) : null;
    const context = `Cliente : ${me?.prenom || "une membre"}${me?.ville ? ", basée à " + me.ville : ""}. ` +
      (season ? `Saison du cycle aujourd'hui : ${SEASONS[season]}` : "Saison du cycle : non renseignée.");

    const client = new Anthropic(); // lit ANTHROPIC_API_KEY
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [
        { type: "text", text: buildSystem(settings.persona || {}, knowledge || []), cache_control: { type: "ephemeral" } },
        { type: "text", text: context },
      ],
      messages,
    } as any);

    let answer = res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
    if (res.stop_reason === "refusal" || !answer) {
      answer = `Je préfère laisser ${settings.persona?.prenom || "la fondatrice"} te répondre elle-même sur ce point. ${ESCALATE}`;
    }
    const escalated = answer.includes(ESCALATE);
    answer = answer.replaceAll(ESCALATE, "").trim();

    const hostName = settings.persona?.prenom || "la fondatrice";
    if (mode === "post" && post_id) {
      await admin.from("comments").insert({ post_id, author_id: null, is_bot: true, contenu: answer });
      // Mail à l'autrice du post (sauf si c'est la fondatrice)
      const { data: post } = await admin.from("posts").select("author_id, titre").eq("id", post_id).single();
      const { data: author } = await admin.from("profiles").select("role").eq("id", post?.author_id).single();
      if (post?.author_id && author?.role !== "host") {
        const to = await recipient(admin, post.author_id);
        if (to) await sendMail(to, `Le double de ${hostName} t'a répondu`, `Le double de ${hostName} (IA) a répondu à ton post${post.titre ? " « " + post.titre + " »" : ""} :`, answer, { label: "Voir la conversation", url: siteUrl("post/" + post_id) });
      }
    } else {
      await admin.from("bot_messages").insert([
        { user_id: user.id, role: "user", contenu: text },
        { user_id: user.id, role: "assistant", contenu: answer },
      ]);
    }
    if (escalated) {
      await admin.from("escalations").insert({ user_id: user.id, source: mode === "post" ? "post" : "dm", post_id: post_id || null, question: text });
      // Mail à la fondatrice : le double n'a pas su répondre
      const host = await hostRecipient(admin);
      if (host) await sendMail(host, `❓ ${me?.prenom || "Une membre"} attend ta réponse`, `Le double n'a pas su répondre à ${me?.prenom || "une membre"}${mode === "post" ? " dans le fil" : " en privé"}. Sa question :`, text, { label: "Répondre", url: siteUrl("admin/reprendre") });
    }
    return json({ answer, escalated });
  } catch (e) {
    console.error(e);
    return json({ error: "Le double a trébuché, réessaie dans un instant." }, 500);
  }
});
