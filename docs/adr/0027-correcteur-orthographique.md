# 0027 — Correcteur orthographique des champs de saisie

- **Statut** : Proposé
- **Date** : 2026-12-20
- **Décideurs** : équipe DataClira

## Contexte

- On rédige beaucoup de texte dans DataClira : notes, motifs de refus, rapports de mission,
  signalements, commentaires, libellés du budget, réponses ouvertes des enquêtes.
- Ce texte part chez les bailleurs, les superviseurs et dans les publications. Les fautes de
  frappe s'y retrouvaient.
- La plate-forme est en français et en anglais.

## Décision

- **Correcteur du navigateur ou du téléphone** :
  - gratuit et hors ligne : aucun texte n'est envoyé à un service extérieur ;
  - les mots douteux sont soulignés ; un clic droit (ou un appui long) propose les
    corrections.
- **Langue** : la page prend la langue de l'interface (`<html lang>`, français ou
  anglais), et le correcteur la suit quand on change de langue.
- **Champs concernés** : toutes les zones de texte, et les champs texte d'une ligne.
  `SpellcheckLayer` les prépare au moment où ils prennent le focus : `spellcheck`, plus
  `autocorrect="on"` pour la correction pendant la frappe (Safari, claviers de téléphone).
- **Champs épargnés** :
  - champs techniques : e-mail, mot de passe, adresse web, téléphone, nombre, date, code
    d'accès ou à usage unique, police à chasse fixe (codes, noms de variables), exemple
    d'adresse web ou de nom de variable (`poids_kg`) ;
  - champs qui fixent eux-mêmes `spellcheck`.
  - Règle testée dans `lib/i18n/spellcheck.ts` (`wantsSpellcheck`).
- **Réponses ouvertes des enquêtes** (téléphone) : les mots douteux sont soulignés, mais
  jamais remplacés d'office (`autocorrect="off"`). Les noms de lieux, de personnes et les
  mots en langue locale restent tels que l'enquêteur les a saisis.

## Conséquences

- Les dictionnaires sont ceux de l'appareil.
  - Chrome se sert des langues activées dans ses réglages ; Firefox et Safari suivent la
    langue de la page.
  - Sans dictionnaire anglais (ou français) installé, rien n'est souligné dans cette
    langue.
- Pas de correction grammaticale : seule l'orthographe est vérifiée.

## Fichiers

- `lib/i18n/spellcheck.ts` et ses tests.
- `components/i18n/spellcheck-layer.tsx`, monté par `LocaleProvider`.
- `components/collect/field/question-input.tsx` (réponses ouvertes).
- E2E : `e2e/spellcheck.spec.ts`.
