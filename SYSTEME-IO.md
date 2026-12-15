# Connexion Agenda SlowBoss → Systeme.io

Quand une utilisatrice crée son compte **et coche la case emails**, elle arrive dans tes contacts Systeme.io avec son prénom et un tag. Ce tag déclenche ta séquence.
Sans la case cochée, rien ne part (RGPD).

## Comment ça marche
Page (index.html) → Edge Function Supabase `systeme-io-sync` → API Systeme.io.
La clé API est rangée dans les secrets Supabase. Elle n'est **jamais** dans la page.

## Mise en route (une fois)
1. **Systeme.io** : crée le tag `agenda-slowboss`, puis note son numéro (visible dans l'adresse quand tu l'ouvres).
2. **Systeme.io** : crée une règle d'automatisation « Tag ajouté = agenda-slowboss → abonner à la campagne (ta séquence de bienvenue) ».
3. **Systeme.io** : crée une clé API (Profil → Paramètres → clés API). Ne la colle nulle part ailleurs qu'à l'étape 4.
4. **Supabase** → Edge Functions → Secrets : ajoute
   - `SYSTEMEIO_API_KEY` = ta clé
   - `SYSTEMEIO_TAG_ID` = le numéro du tag
5. **Déployer la fonction** : `supabase functions deploy systeme-io-sync`
   (ou dans le tableau de bord Supabase : Edge Functions → créer `systeme-io-sync` → coller `supabase/functions/systeme-io-sync/index.ts`).
6. Republier la page.

## Recette
- Inscription test avec ton adresse, case cochée → contact + tag dans Systeme.io, 1er email reçu (vérifie les indésirables).
- Inscription test case **non** cochée → rien dans Systeme.io.
- Si la confirmation d'email est activée dans Supabase, la synchro se fait à la première connexion après confirmation.

## Si ça coince
Supabase → Edge Functions → `systeme-io-sync` → Logs. Le message d'erreur Systeme.io y est.
