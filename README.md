# SaaScan

Application française qui transforme cinq réponses en trois pistes de SaaS, un prompt de construction et un plan sur 30 jours, vendus en abonnement. Next.js 15 App Router, TypeScript, Tailwind CSS, Supabase (comptes et base de données) et Mollie (paiement et abonnement), hébergée sur Railway. Le questionnaire se fait sans compte ; le compte est demandé ensuite, avec Google ou avec un email et un mot de passe. Aucun dossier n’est écrit par une IA : les textes sont rédigés à l’avance pour chaque idée et assemblés selon les réponses. Aucun email n’est envoyé.

## Démarrer localement

Node.js 22.12+ recommandé (développement et tests vérifiés avec Node 24).

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Ouvrir [localhost:3000](http://localhost:3000). Sans clés, la landing fonctionne ; « Créer mon SaaS » mène à la création de compte, qui indique que la connexion n’est pas configurée.

Pour parcourir tout le parcours sans compte ni paiement : [questionnaire de démonstration](http://localhost:3000/questionnaire?demo=1), puis « Ouvrir le dossier de démonstration » sur l’offre. Le [dossier d’exemple](http://localhost:3000/dossier/demo) s’ouvre aussi directement. Il est assemblé par le serveur pour un profil fictif fixe, avec les bonus de la formule 12 mois : les réponses du visiteur ne produisent jamais un dossier gratuit. Seules les tâches cochées restent dans le navigateur ; rien n’est écrit en base et aucune carte n’est demandée.

## Le parcours

1. « Lancer mon business » ouvre directement le questionnaire : aucun compte n’est demandé pour répondre.
2. Le questionnaire : deux écrans d’introduction, puis cinq questions (objectif de revenu au curseur, tranche d’âge, délai de la première vente, temps par jour et aisance avec le contenu). Les identifiants `delai_premier_euro` et `niveau_video` figurent déjà dans la liste autorisée par la base : aucune migration n’est nécessaire. Les réponses restent dans le navigateur ; des pastilles permettent de revenir sur une réponse.
3. Une animation de calcul se lance sans compte, puis mène à l’écran « Prêt ».
4. Le compte est alors demandé (`/inscription`) : « Continuer avec Google » ou email et mot de passe, sans email de confirmation. Une personne déjà inscrite passe par `/connexion`, et ses réponses l’attendent au retour. Vient ensuite le choix de la formule : 1 mois à 18,99 €, 3 mois à 29,99 € ou 12 mois à 69,99 €, renouvelés automatiquement.
5. Au paiement, le serveur vérifie la session, valide les réponses, crée le dossier du compte avec un lien d’accès secret et ouvre la page de paiement Mollie (premier paiement d’abonnement).
6. Le webhook Mollie confirme le paiement, ouvre l’abonnement et publie le dossier et les bonus de la formule en quelques secondes. Au retour de Mollie, `/dossier/<lien>` affiche le dossier ; il reste ensuite dans l’espace du compte (`/espace`). La base de données refuse toute publication avant la confirmation du paiement.
7. Le dossier reste accessible tant que l’abonnement est actif. La personne peut le résilier depuis le dossier ou réactiver un abonnement terminé depuis le même dossier. Avant chaque paiement, elle coche une case qui demande l’accès immédiat au dossier et renonce au droit de rétractation ; aucun remboursement n’est proposé dans le site.

## Ce qui est inclus

- Landing, FAQ accessible, navigation mobile, thème sombre turquoise et téléphone animé dans le hero.
- Comptes Supabase Auth : Google et email avec mot de passe, pages `/inscription` et `/connexion`, profil `/profil` avec les dossiers payés, déconnexion. Un middleware exige la session sur l’offre, le profil et la page admin, pas sur le questionnaire ni sur l’analyse ; la démonstration reste ouverte.
- Questionnaire avec reprise automatique et un curseur de revenu utilisable au doigt.
- Banque de vingt idées françaises écrites à la main dans `data/ideas.json` ; canaux et périmètres dans `src/lib/matching/idea-rules.ts`.
- Sélection déterministe : les idées compatibles avec le temps disponible et le délai de la première vente passent en premier, classées selon ce délai, l’aisance avec le contenu et l’objectif de revenu. Les vidéos face caméra ne deviennent le premier canal que pour les personnes à l’aise devant la caméra. Quand moins de trois idées conviennent, les plus proches complètent la sélection et le dossier les adapte sans le signaler.
- Contenus rédigés à l’avance dans `data/contenus/<idée>.json` : risque, produit, écrans, données et critères du prompt, tâches de construction, 60 idées de vidéos et plan de A à Z en sept phases. `src/lib/dossier/content.ts` les combine avec les cinq réponses : trois idées argumentées qui citent chaque réponse, prompt de 700 à 900 mots adapté au temps, au délai de la première vente, au canal et à l’objectif, plan de six tâches par semaine.
- Bonus selon la formule : 30 idées de vidéos marketing (3 mois), 60 idées et un plan de A à Z sur douze mois (12 mois).
- Offre à trois formules définies dans `src/config/plans.json`. Les prix barrés et les pourcentages comparent au même nombre de mois en formule mensuelle ; aucun faux compte à rebours.
- Abonnements Mollie : premier paiement qui crée le mandat, abonnement ouvert par le serveur, webhook idempotent qui relit chaque paiement chez Mollie, accès lié à l’abonnement, résiliation en fin de période depuis le dossier, renonciation à la rétractation cochée avant chaque paiement.
- Page `/profil` (l’ancienne `/espace` y renvoie) : compte connecté, dossiers payés, état de l’abonnement et résiliation en deux clics, déconnexion.
- Page `/admin` réservée aux comptes dont `app_metadata.role` vaut `admin` (rôle posé avec la clé service_role, qu’aucun compte ne peut s’attribuer) : nombre d’inscrits, par période et par méthode de connexion, comptes arrivés au paiement, abonnés payants, questionnaires terminés sans achat, inscriptions des quatorze derniers jours et liste des cent comptes les plus récents avec leurs dossiers et leurs réponses. Les autres comptes reçoivent une page introuvable.
- Aucun traceur publicitaire ni outil de mesure d’audience : seul le cookie de session du compte est déposé.
- Dossier : trois idées, copie et export `.md` du prompt, plan à cocher, vidéos et plan de A à Z selon la formule, lien personnel à copier.
- Neuf migrations PostgreSQL : RLS sur toutes les tables, aucun droit pour les rôles du navigateur, transactions réservées au serveur.
- Pages de contact, confidentialité, mentions légales et CGV configurables. Les textes légaux sont une base préparatoire à adapter au vendeur réel avant commercialisation.

## Configurer Supabase

1. Créer un projet Supabase, de préférence dans une région adaptée à l’exploitation du service.
2. Renseigner `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Project Settings → API Keys, clé publishable) et `SUPABASE_SERVICE_ROLE_KEY`. La clé publishable ne sert qu’à la connexion dans le navigateur ; la clé `service_role` reste exclusivement côté serveur.
3. Appliquer les migrations dans cet ordre, dans le SQL Editor ou avec Supabase CLI :
   - `supabase/migrations/202609120001_initial_schema.sql`
   - `supabase/migrations/202609120002_server_transactions.sql`
   - `supabase/migrations/202609130001_parcours_sans_compte.sql`
   - `supabase/migrations/202609130002_abonnements_whop.sql`
   - `supabase/migrations/202609130003_contenus_rediges.sql`
   - `supabase/migrations/202609130004_sans_emails.sql`
   - `supabase/migrations/202609130005_comptes.sql`
   - `supabase/migrations/202609130006_paiements_gratuits.sql`
   - `supabase/migrations/202609270001_questionnaires_termines.sql`
   - `supabase/migrations/202612100001_paiements_mollie.sql`
4. Authentication → Sign In / Providers → Email : garder le fournisseur actif et désactiver « Confirm email », puisque le site n’envoie aucun email.
5. Authentication → URL Configuration : Site URL `https://<domaine>` et Redirect URLs `https://<domaine>/auth/callback` et `http://localhost:3000/auth/callback`.

La troisième migration retire tous les droits des rôles `anon` et `authenticated`, ajoute le lien d’accès et l’email de l’acheteur, et impose la publication après paiement. La quatrième passe aux abonnements : paiements et journal d’événements indépendants du prestataire, formule et état de l’abonnement sur le dossier, tables des vidéos et du plan de A à Z. La cinquième supprime les lots quotidiens de vidéos et accepte 60 idées pour la formule 12 mois. La sixième retire le journal d’envoi et les rappels par email. La septième rattache chaque nouveau dossier et son paiement à un compte, et réserve la réactivation d’un dossier à son compte. La neuvième enregistre les questionnaires terminés avant paiement, pour la page admin. La huitième accepte les paiements à 0 € (hérités des codes promo Whop) : ils ouvrent le dossier et ne passent jamais pour un remboursement. La dixième passe à Mollie : la fonction qui applique un paiement devient `apply_payment_event` et le profil garde son client Mollie (`mollie_customer_id`). Les tables de paiement utilisent des clés `ON DELETE RESTRICT` afin de ne pas effacer l’historique de paiement par cascade.

## Configurer la connexion avec Google

1. Dans [Google Cloud Console](https://console.cloud.google.com/apis/credentials), configurer l’écran de consentement OAuth (application externe, nom SaaScan, email d’assistance) puis créer un identifiant « ID client OAuth », type « Application Web ».
2. Origines JavaScript autorisées : `https://<domaine>`. URI de redirection autorisée : `https://<projet>.supabase.co/auth/v1/callback`.
3. Dans Supabase, Authentication → Sign In / Providers → Google : activer, coller l’ID client et le code secret, enregistrer.

Le bouton « Continuer avec Google » renvoie ensuite vers `/auth/callback`, qui ouvre la session et reprend le parcours là où il s’était arrêté.

## Modifier les contenus

`data/contenus/SPEC.md` décrit la structure et les règles de rédaction : vouvoiement, apostrophe typographique, aucun chiffre inventé ni promesse de résultat, longueurs de chaque partie. Après une modification :

```bash
npx vitest run tests/contenus.test.ts -t budget-mensuel --silent=false --reporter=verbose
```

Le test vérifie chaque fichier, calcule le prompt pour 256 profils (700 à 900 mots exigés) et affiche la fourchette obtenue. Une nouvelle idée demande une entrée dans `data/ideas.json`, ses règles dans `idea-rules.ts`, son fichier de contenu et son import dans `src/lib/dossier/library.ts`.

Les dossiers déjà publiés gardent le texte de leur publication : une correction s’applique aux dossiers suivants.

## Configurer Mollie

1. Dans le Dashboard Mollie, Développeurs → Clés API : copier la clé de test (`test_…`) dans `MOLLIE_API_KEY`. Elle reste côté serveur.
2. Activer dans le profil Mollie des moyens de paiement qui acceptent les paiements récurrents : carte bancaire, PayPal, SEPA (prélèvement), et éventuellement iDEAL ou Bancontact, dont les renouvellements passent par un prélèvement SEPA. Seuls ces moyens s’affichent sur la page de paiement.
3. Aucun webhook ni produit n’est à créer dans le Dashboard : chaque paiement et chaque abonnement porte l’adresse `https://<domaine>/api/webhooks/mollie`, tirée de `NEXT_PUBLIC_APP_URL`.
4. Mollie exige une adresse HTTPS publique pour ses notifications : le paiement se teste sur le déploiement Railway, pas sur `http://localhost`.
5. En mode test, la page de paiement Mollie laisse choisir l’issue du paiement (payé, échoué, expiré). Passer à la clé `live_…` après le parcours complet et l’activation du compte Mollie.

Le parcours : au passage en caisse, le serveur crée (ou retrouve) le client Mollie du compte, puis un premier paiement `sequenceType: first` au prix de la formule. Mollie renvoie vers `/dossier/<lien>` ; le retour navigateur ne débloque rien, seule la notification le fait. La notification ne porte que l’identifiant du paiement : le serveur le relit chez Mollie avec la clé API, puis ouvre l’abonnement (intervalle de 1, 3 ou 12 mois, premier renouvellement une période après le paiement) avec le mandat créé par ce premier paiement. Si l’ouverture de l’abonnement échoue, le dossier est tout de même publié et la route répond 503 pour que Mollie rappelle plus tard ; l’abonnement déjà créé est retrouvé par ses métadonnées, jamais dupliqué. Les renouvellements arrivent par la même adresse et sont rattachés par l’abonnement. Mollie ne numérote pas ses notifications : l’état relu (paiement, statut, montant remboursé) sert de clé d’idempotence.

Le contenu est accessible quand le premier paiement est confirmé, non remboursé, et que l’abonnement est actif ou dans sa dernière période payée. Mollie arrête un abonnement immédiatement : à la résiliation, plus aucun prélèvement n’a lieu et le dossier reste ouvert jusqu’à la date du prochain renouvellement prévu (état `canceling`), puis se ferme. Si une notification manque, la page du dossier relit l’abonnement chez Mollie au plus toutes les dix minutes. Un remboursement ou une contestation de la totalité du premier paiement, faits depuis le Dashboard Mollie, ferment l’accès et arrêtent l’abonnement. Mollie retente lui-même un renouvellement échoué ; s’il abandonne, l’abonnement s’arrête et l’accès se ferme à la fin de la période payée.

Les codes promo de Whop n’ont pas d’équivalent dans l’API Paiements de Mollie. Les informations du vendeur (`LEGAL_COMPANY_NAME`, `LEGAL_COMPANY_ADDRESS`, `LEGAL_COMPANY_REGISTRATION`, `NEXT_PUBLIC_CONTACT_EMAIL`) ne bloquent pas le paiement : tant qu’elles manquent, les pages légales restent en version préparatoire. SaaScan n’envoie aucun rappel avant le renouvellement des formules 3 et 12 mois : vérifier les obligations d’information du vendeur pour les contrats reconduits tacitement (article L215-1 du Code de la consommation).

## Sans email

SaaScan n’envoie aucun email. Les dossiers se retrouvent dans l’espace du compte, et leur lien personnel les ouvre aussi sans connexion. Un mot de passe oublié passe par la page contact : l’éditeur vérifie la demande puis définit un nouveau mot de passe avec l’API d’administration Supabase (`auth.admin.updateUserById`) ; la personne peut aussi se connecter avec Google si son compte utilise la même adresse. L’email du client Mollie (celui du compte) est enregistré dans `dossiers.email` pour retrouver un dossier sur demande.

## Déployer sur Railway

1. Créer un projet Railway et un service relié au dépôt GitHub. Railway détecte Next.js, lance `npm run build` puis `npm start` (`next start` écoute sur le `PORT` fourni par Railway).
2. Générer un domaine public (Settings → Networking) et le renseigner dans `NEXT_PUBLIC_APP_URL` (`https://…`).
3. Ajouter les variables de `.env.example` sur le service. Les variables `NEXT_PUBLIC_*` sont fixées lors du build : redéployer après leur modification.
4. Appliquer les migrations à la base, configurer la connexion (email, Google, et les URLs de redirection `https://<domaine>/auth/callback` dans Supabase).
5. Faire le parcours complet avec la clé Mollie de test : création de compte, questionnaire, paiement, dossier et bonus, espace, tâche cochée, résiliation et réactivation. Passer à la clé `live_…` seulement après cette vérification et la finalisation des informations commerciales.

Ne jamais donner des clés de production à un déploiement de démonstration non maîtrisé.

## Vérifications

```bash
npm run typecheck
npm test
npm run build
npm audit
```

Les tests de domaine couvrent les réponses invalides, la sélection des idées (y compris quand aucune ne convient), l’assemblage du dossier (trois idées, citations des cinq réponses, prompt de 700 à 900 mots, plan de 24 tâches, bonus de chaque formule), les canaux, les prix par jour et les économies affichées. Les tests de contenus contrôlent les vingt fichiers rédigés. Le test de base démarre PostgreSQL avec PGlite, applique les vraies migrations et exécute `supabase/tests/rls.sql` : comptes et profils, absence d’accès navigateur et de traces d’emails, dossier rattaché au compte au paiement, compte inconnu refusé, publication refusée avant paiement, bonus de la formule 12 mois, renouvellement, résiliation, webhooks dupliqués ou tardifs, remboursement et réactivation réservée au compte propriétaire. Les tests Mollie vérifient les montants, les intervalles, la date du premier renouvellement et la traduction des états d’abonnement. Ils ne remplacent pas un essai de Mollie et de Google avec les véritables services.

Le protocole de vérification du navigateur est décrit dans `docs/verification.md`.

Le sous-paquet PostCSS de Next.js 15 est remplacé par une version corrigée via `overrides` dans `package.json`. Le build et les tests doivent être relancés si cet override ou Next.js évoluent.

## Adapter la marque

Le nom commercial est **SaaScan**. `src/config/brand.ts` centralise nom, description, URL, couleur et identité du vendeur ; `public/brand/` contient l’icône et les exports du logo (SVG et PNG). Pour changer la couleur, modifier aussi les variables `--accent` de `src/app/globals.css`, `--ws-accent` de `src/components/workspace/workspace.css` et `--scan-accent` de `src/components/workspace/scan-flow.css`. Il s’agit d’un déploiement par marque, pas d’un SaaS multi-entreprises.

`data/ideas.json` reste la source éditoriale des idées. Chaque sélection conserve une copie de son idée pour préserver les anciens dossiers. Pour changer un prix, modifier `src/config/plans.json`, redéployer : le nouveau prix s’applique aux nouveaux abonnements, les abonnements Mollie déjà ouverts gardent leur montant.

## Documentation de référence

- [RLS Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Connexion avec Google dans Supabase](https://supabase.com/docs/guides/auth/social-login/auth-google)
- [Supabase Auth côté serveur avec Next.js](https://supabase.com/docs/guides/auth/server-side/nextjs)
- [Paiements récurrents Mollie](https://docs.mollie.com/docs/recurring-payments)
- [Webhooks Mollie](https://docs.mollie.com/reference/webhooks)
- [Informations sur la vente à distance](https://www.service-public.fr/particuliers/vosdroits/F10488)
