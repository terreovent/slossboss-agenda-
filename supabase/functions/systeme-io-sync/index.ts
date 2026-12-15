// Supabase Edge Function : envoie une inscrite de l'agenda SlowBoss vers Systeme.io.
// La clé API Systeme.io reste ici, côté serveur (secret Supabase), jamais dans la page.
//
// Secrets à définir (Supabase > Edge Functions > Secrets) :
//   SYSTEMEIO_API_KEY   clé API publique Systeme.io
//   SYSTEMEIO_TAG_ID    id numérique du tag à poser (ex : "agenda-slowboss")
// SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement.

import { createClient } from "npm:@supabase/supabase-js@2";

const SIO_BASE = "https://api.systeme.io/api";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function sio(method: string, path: string, body?: unknown) {
  const res = await fetch(`${SIO_BASE}${path}`, {
    method,
    headers: {
      "X-API-Key": Deno.env.get("SYSTEMEIO_API_KEY")!,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

// Retrouve l'id d'un contact existant (Systeme.io refuse les doublons d'email).
async function findContactId(email: string): Promise<number | null> {
  const r = await sio("GET", `/contacts?email=${encodeURIComponent(email)}`);
  const items = r.data?.items ?? r.data?.["hydra:member"] ?? [];
  const hit = items.find((c: { email?: string }) => c.email?.toLowerCase() === email.toLowerCase());
  return hit?.id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  if (!Deno.env.get("SYSTEMEIO_API_KEY")) return json({ error: "missing_api_key" }, 500);

  // 1. On n'accepte que des utilisatrices connectées : l'email vient du jeton, pas du navigateur.
  const authHeader = req.headers.get("Authorization") ?? "";
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error } = await asUser.auth.getUser();
  if (error || !user?.email) return json({ error: "unauthorized" }, 401);

  // 2. Consentement marketing obligatoire, et une seule synchro par compte.
  const meta = user.user_metadata ?? {};
  if (!meta.marketing_consent) return json({ skipped: "no_consent" });
  if (user.app_metadata?.systeme_io_contact_id) return json({ skipped: "already_synced" });

  // 3. Création du contact (ou récupération s'il existe déjà).
  const fields = meta.name ? [{ slug: "first_name", value: String(meta.name) }] : [];
  let contactId: number | null = null;
  const created = await sio("POST", "/contacts", { email: user.email, locale: "fr", fields });
  if (created.ok) contactId = created.data?.id ?? null;
  else if (created.status === 422 || created.status === 409) contactId = await findContactId(user.email);
  else return json({ error: "systeme_io_create_failed", status: created.status, detail: created.data }, 502);

  if (!contactId) return json({ error: "contact_not_found" }, 502);

  // 4. Tag => c'est lui qui déclenche ta règle d'automatisation / séquence dans Systeme.io.
  const tagId = Number(Deno.env.get("SYSTEMEIO_TAG_ID"));
  if (tagId) {
    const tagged = await sio("POST", `/contacts/${contactId}/tags`, { tagId });
    // 422 = tag déjà posé : pas grave.
    if (!tagged.ok && tagged.status !== 422) {
      return json({ error: "systeme_io_tag_failed", status: tagged.status, detail: tagged.data }, 502);
    }
  }

  // 5. On note la synchro dans app_metadata (non modifiable par l'utilisatrice).
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { ...user.app_metadata, systeme_io_contact_id: contactId },
  });

  return json({ ok: true, contactId });
});
