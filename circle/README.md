# Le Cercle (SlowBoss) : ta plateforme communauté + accompagnement + double IA

L'équivalent de Circle, chez toi, à ton image. Tout tient dans `index.html` + une base Supabase.

## Ce qu'il y a dedans

| Onglet | Pour qui | Ce que ça fait |
|---|---|---|
| **Communauté** | toutes | Fil + espaces (Annonces, Bienvenue, Cycle & business, Questions, Victoires, Sur la route), posts, likes, commentaires, épinglage |
| **Accompagnement** | toutes | Modules → leçons (texte + vidéo YouTube/Vimeo/lien), progression, déblocage à J+X, **module conseillé selon la saison du cycle** |
| **Lives** | toutes | Lives à venir, bouton « + Agenda » (.ics), replays |
| **Mon double** | toutes | Chat privé 24/7 avec ton double IA, qui adapte ses conseils à la saison de la cliente |
| **Membres** | toutes | Annuaire avec la saison de chacune (si elle accepte de la partager) |
| **Mon profil** | toutes | Infos + cycle (dernières règles, durée) → calcul automatique de la saison |
| **Espace fondatrice** | toi | Voix du double, base de connaissances, **questions à reprendre**, programme, lives, espaces, suivi de progression des clientes |

### Le double, en clair
- Il répond **avec ta voix** (tu la décris dans *Espace fondatrice → Le double*) et **ta base de connaissances**.
- Il est **toujours affiché comme IA** (« Le double de [prénom] · IA ») : tes clientes savent à qui elles parlent. C'est la loi (AI Act) et c'est ta crédibilité.
- Quand il ne sait pas, ou que ça demande **ta** décision (remboursement, tarif, cas perso), il ne devine pas : il dit qu'il te transmet, et la question atterrit dans **À reprendre**.
- Il ne fait jamais de conseil médical et renvoie vers un·e pro de santé.
- Dans le fil, une membre coche « Le double répond », ou tu cliques « ✦ Demander au double » sous un post.

## 1. Tester tout de suite (mode démo)
Ouvre `index.html` dans ton navigateur. C'est tout.
Données fictives, stockées dans ton navigateur. Bouton en bas à gauche : *Voir comme une cliente*.
En démo, le double pioche seulement dans la base de connaissances. Le vrai cerveau arrive à l'étape 2.

## 2. Passer en vrai (≈ 30 min)

**a. Base de données**
1. Crée un projet sur [supabase.com](https://supabase.com) (gratuit pour démarrer, hébergé en UE si tu choisis la région Paris/Francfort).
2. *SQL Editor → New query* → colle tout `supabase/schema.sql` → *Run*.
3. Dans `index.html`, en haut du script, remplis `SUPABASE_URL` et `SUPABASE_ANON_KEY` (*Project settings → API*).

**b. Ton compte fondatrice**
1. Ouvre la page, crée ton compte.
2. Dans le *SQL Editor* : `update public.profiles set role = 'host' where id = (select id from auth.users where email = 'TON_EMAIL');`

**c. Brancher le double (Claude)**
1. Crée une clé API sur [console.anthropic.com](https://console.anthropic.com).
2. Dans un terminal :
   ```bash
   npm i -g supabase
   supabase login
   supabase link --project-ref TON_REF_PROJET
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
   supabase functions deploy double
   ```
   (à lancer depuis le dossier `circle/`)
3. Va dans *Espace fondatrice → Le double*, remplis ta voix, ajoute 10-20 réponses dans la base de connaissances. Plus c'est précis, plus il sonne comme toi.

**d. Les mails (Brevo, boîte française, gratuit jusqu'à 300 mails/jour)**
1. Crée un compte sur [brevo.com](https://www.brevo.com) et valide ton adresse d'expédition (*Expéditeurs & IP*).
2. Crée une clé API (*SMTP & API → Clés API*).
3. Dans le terminal :
   ```bash
   supabase secrets set BREVO_API_KEY=xkeysib-... MAIL_FROM=ton@adresse.fr SITE_URL=https://ton-lien-du-cercle
   supabase functions deploy double
   supabase functions deploy notify
   ```

Qui reçoit quoi :
| Quand | Qui reçoit le mail |
|---|---|
| Le double ne sait pas répondre | **toi**, avec la question et un bouton « Répondre » |
| Le double répond au post d'une cliente | **la cliente** |
| Tu réponds au post d'une cliente | **la cliente** |
| Tu réponds à une question transmise (onglet *À reprendre*) | **la cliente** (ta réponse s'affiche aussi dans son chat, en doré « en personne ») |

Chacune peut couper les mails dans *Mon profil*. Pas de mail pour les réponses du chat privé avec le double : elle les lit en direct.

**e. Mettre en ligne**
Dépose `index.html` sur Netlify (glisser-déposer), Vercel, GitHub Pages ou ton hébergeur. Envoie le lien à tes clientes : chaque inscrite devient membre.

## Coûts à prévoir
- Supabase : 0 € jusqu'à ~50 000 utilisatrices actives/mois, puis 25 $/mois.
- Double IA (modèle Claude Opus 5.5) : de l'ordre de 1 à 2 centimes par réponse. 100 questions/jour ≈ 30-60 €/mois. Pour diviser la facture, change `MODEL` dans `supabase/functions/double/index.ts` (`claude-sonnet-5-5` ou `claude-haiku-5-5`).
- Hébergement de la page : 0 € (Netlify/GitHub Pages).

## À ajouter ensuite (si besoin)
- Paiement / accès réservé aux clientes payantes (Stripe ou Systeme.io → inscription)
- Mail de rappel « live dans 1 h »
- Messages privés entre membres
- Lier l'agenda SlowBoss (`../index.html`) pour partager le même cycle
