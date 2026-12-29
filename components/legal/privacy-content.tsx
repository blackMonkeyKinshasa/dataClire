"use client";

import { captchaSiteKey } from "@/lib/auth/captcha";
import { ContactLink, LegalPage } from "@/components/legal/legal-page";
import { tr } from "@/lib/i18n";

/**
 * Règles de confidentialité. À tenir à jour avec le comportement réel de l'application
 * (docs/SECURITY.md, ADR 0007, 0010, 0011, 0012) : toute nouvelle collecte ou tout nouveau
 * prestataire doit apparaître ici.
 */
export function PrivacyContent() {
  return (
    <LegalPage
      title={tr("Règles de confidentialité", "Privacy policy")}
      updated={tr("29 décembre 2026", "December 29, 2026")}
      intro={
        <p>
          {tr(
            "Moko est un outil de préparation et d’analyse de données de recherche. Par défaut, il fonctionne entièrement dans votre navigateur : vos données de recherche restent sur votre appareil. Cette page explique ce que nous recevons lorsque vous créez un compte ou choisissez d’envoyer un projet dans le cloud, pourquoi, et quels sont vos droits.",
            "Moko is a tool to prepare and analyse research data. By default it runs entirely in your browser: your research data stays on your device. This page explains what we receive when you create an account or choose to send a project to the cloud, why, and what your rights are.",
          )}
        </p>
      }
      sections={[
        {
          title: tr("Utilisation sans compte (mode local)", "Use without an account (local mode)"),
          body: (
            <p>
              {tr(
                "Sans compte, vos fichiers, projets et réglages sont enregistrés uniquement dans le stockage de votre navigateur (IndexedDB et stockage local). Ils ne sont pas envoyés à nos serveurs. Les vider dans votre navigateur les supprime définitivement.",
                "Without an account, your files, projects and settings are saved only in your browser storage (IndexedDB and local storage). They are not sent to our servers. Clearing them in your browser deletes them permanently.",
              )}
            </p>
          ),
        },
        {
          title: tr("Données de compte", "Account data"),
          body: (
            <>
              <p>{tr("Si vous créez un compte, nous enregistrons :", "If you create an account, we store:")}</p>
              <ul>
                <li>{tr("votre adresse e-mail, qui sert à vous envoyer un code de connexion à 6 chiffres (il n’y a pas de mot de passe) ;", "your email address, used to send you a 6-digit sign-in code (there is no password);")}</li>
                <li>{tr("votre nom et, si vous les indiquez, votre institution et votre numéro de téléphone (facultatif) ;", "your name and, if you provide them, your institution and phone number (optional);")}</li>
                <li>{tr("votre pays et, si vous les indiquez, votre province et votre ville. À la première connexion, ils sont proposés d’après votre adresse IP (localisation approximative, lue par notre hébergeur) ; vous les corrigez librement. Nous ne gardons ni l’adresse IP ni de coordonnées GPS, et cette localisation n’est visible que de vous ;", "your country and, if you provide them, your province and city. On first sign-in they are suggested from your IP address (approximate location, read by our host); you can freely correct them. We keep neither the IP address nor GPS coordinates, and this location is visible only to you;")}</li>
                <li>{tr("votre rôle dans les organisations dont vous êtes membre, et vos préférences (stockage local ou cloud) ;", "your role in the organizations you belong to, and your preferences (local or cloud storage);")}</li>
                <li>{tr("la date et la version des conditions d’utilisation acceptées, les dates de connexion et un journal des actions importantes (création de projet, invitation, changement de rôle), pour la sécurité de votre compte et de votre organisation.", "the date and version of the terms of service you accepted, sign-in dates and a log of important actions (project creation, invitations, role changes), for the security of your account and organization.")}</li>
              </ul>
              <p>{tr("Ces données servent uniquement à vous identifier, à faire fonctionner le service et à vous contacter au sujet de votre compte. Elles ne sont ni vendues, ni louées, ni utilisées pour de la publicité.", "This data is used only to identify you, run the service and contact you about your account. It is never sold, rented or used for advertising.")}</p>
            </>
          ),
        },
        {
          title: tr("Connexion avec Google", "Sign in with Google"),
          body: (
            <>
              <p>
                {tr(
                  "Si vous choisissez « Continuer avec Google », Google nous transmet votre adresse e-mail, votre nom et, le cas échéant, votre photo de profil (autorisations « email », « profile » et « openid »). Nous n’accédons à aucune autre donnée de votre compte Google : ni Gmail, ni Drive, ni contacts, ni agenda.",
                  "If you choose “Continue with Google”, Google sends us your email address, your name and, if any, your profile picture (“email”, “profile” and “openid” scopes). We access no other data from your Google account: no Gmail, Drive, contacts or calendar.",
                )}
              </p>
              <p>
                {tr(
                  "Ces informations servent uniquement à créer et ouvrir votre compte Moko. Elles ne sont pas partagées avec des tiers, sauf les prestataires techniques listés plus bas qui hébergent le service. L’utilisation des informations reçues des API Google respecte la ",
                  "This information is used only to create and open your Moko account. It is not shared with third parties, except the technical providers listed below that host the service. Use of information received from Google APIs adheres to the ",
                )}
                <a className="text-cyan-700 underline underline-offset-2 dark:text-cyan-400" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
                  Google API Services User Data Policy
                </a>
                {tr(", y compris les exigences d’utilisation limitée (Limited Use).", ", including the Limited Use requirements.")}
              </p>
              <p>{tr("Vous pouvez retirer l’accès à tout moment depuis les paramètres de votre compte Google (Sécurité → Applications tierces).", "You can revoke access at any time from your Google account settings (Security → Third-party apps).")}</p>
            </>
          ),
        },
        {
          title: tr("Projets envoyés dans le cloud", "Projects sent to the cloud"),
          body: (
            <>
              <p>
                {tr(
                  "Vous choisissez, projet par projet, de travailler seulement en local ou d’envoyer le projet dans le cloud. Seuls les projets que vous envoyez sont stockés chez nous : fichiers de données, versions, dictionnaire des variables et résultats de contrôle.",
                  "You choose, project by project, to work locally only or to send the project to the cloud. Only the projects you send are stored with us: data files, versions, codebook and check results.",
                )}
              </p>
              <p>
                {tr(
                  "Ces données sont accessibles seulement aux membres de votre organisation, selon leur rôle (contrôle d’accès appliqué par la base de données). Les outils de supervision de l’équipe Moko ne voient que des compteurs et des informations techniques ; le contenu des projets sert à faire fonctionner le service et à entraîner nos modèles d’intelligence artificielle (voir plus bas).",
                  "This data is accessible only to members of your organization, according to their role (access control enforced by the database). The Moko team’s monitoring tools only see counts and technical information; project content is used to run the service and to train our artificial intelligence models (see below).",
                )}
              </p>
              <p>{tr("Vous restez responsable des données de recherche que vous importez (voir les conditions d’utilisation).", "You remain responsible for the research data you import (see the terms of service).")}</p>
            </>
          ),
        },
        {
          title: tr("Entraînement de nos modèles d’IA", "Training our AI models"),
          body: (
            <>
              <p>
                {tr(
                  "Les données enregistrées dans le cloud peuvent servir à entraîner et améliorer les modèles d’intelligence artificielle de Moko : projets et leurs fichiers, dictionnaires de variables, corrections, questionnaires, fiches de terrain et fichiers joints (photos, signatures, sons, vidéos), rapports. Cet entraînement est fait par l’équipe Moko et ses prestataires techniques ; les données ne sont ni vendues ni cédées à des tiers.",
                  "Data stored in the cloud may be used to train and improve Moko’s artificial intelligence models: projects and their files, codebooks, corrections, questionnaires, field records and attached files (photos, signatures, audio, video), reports. This training is done by the Moko team and its technical providers; the data is never sold or transferred to third parties.",
                )}
              </p>
              <p>
                {tr(
                  "Ne servent jamais à cet entraînement : les projets gardés en mode local, qui ne quittent pas votre appareil, et les informations reçues de Google lors de la connexion (adresse e-mail, nom, photo de profil).",
                  "Never used for this training: projects kept in local mode, which never leave your device, and the information received from Google at sign-in (email address, name, profile picture).",
                )}
              </p>
              <p>{tr("L’organisation qui mène une enquête doit informer les personnes interrogées de cette utilisation et recueillir leur consentement lorsque la loi l’exige. Vous pouvez vous opposer à ce traitement comme indiqué dans « Vos droits ».", "The organization running a survey must inform respondents of this use and obtain their consent where the law requires it. You can object to this processing as explained in “Your rights”.")}</p>
            </>
          ),
        },
        {
          title: tr("Collecte sur le terrain", "Field data collection"),
          body: (
            <p>
              {tr(
                "Les enquêteurs n’ont pas de compte : ils utilisent un code d’accès remis par le chercheur. Nous enregistrons le nom affiché et, si le chercheur l’indique, le téléphone de l’enquêteur, ainsi que les fiches envoyées et leur date de réception. Les répondants d’un lien public n’ont pas de compte non plus ; leurs réponses sont rattachées à l’enquête de l’organisation qui l’a publiée. Le chercheur est responsable du consentement des personnes interrogées.",
                "Enumerators have no account: they use an access code given by the researcher. We store the enumerator’s display name and, if the researcher enters it, their phone number, along with the submitted forms and when they were received. Respondents to a public link have no account either; their answers belong to the survey of the organization that published it. The researcher is responsible for obtaining respondents’ consent.",
              )}
            </p>
          ),
        },
        {
          title: tr("KoboToolbox et ODK Central", "KoboToolbox and ODK Central"),
          body: (
            <p>
              {tr(
                "Pour importer depuis KoboToolbox ou ODK Central, votre navigateur passe par un relais de notre serveur qui transmet la requête et la réponse sans les enregistrer ni les journaliser. Vos identifiants de connexion à ces plateformes restent dans votre navigateur, si vous choisissez de les mémoriser.",
                "To import from KoboToolbox or ODK Central, your browser goes through a relay on our server that forwards the request and response without storing or logging them. Your credentials for these platforms stay in your browser, if you choose to remember them.",
              )}
            </p>
          ),
        },
        {
          title: tr("Prestataires techniques", "Service providers"),
          body: (
            <>
              <p>{tr("Nous faisons appel aux prestataires suivants, qui traitent des données pour notre compte :", "We use the following providers, which process data on our behalf:")}</p>
              <ul>
                <li>{tr("Supabase : base de données, authentification et stockage des fichiers, hébergés dans l’Union européenne (Irlande).", "Supabase: database, authentication and file storage, hosted in the European Union (Ireland).")}</li>
                <li>{tr("Vercel : hébergement du site et mesure d’audience anonyme (Vercel Web Analytics, sans cookie ni identifiant personnel).", "Vercel: website hosting and anonymous audience measurement (Vercel Web Analytics, no cookies or personal identifiers).")}</li>
                {captchaSiteKey() ? <li>{tr("hCaptcha (Intuition Machines) : protection anti-robot de l’envoi du code de connexion.", "hCaptcha (Intuition Machines): bot protection for sending the sign-in code.")}</li> : null}
                <li>{tr("Google : seulement si vous choisissez la connexion avec Google.", "Google: only if you choose to sign in with Google.")}</li>
                <li>{tr("Un prestataire d’envoi d’e-mails, pour les codes de connexion et les invitations.", "An email delivery provider, for sign-in codes and invitations.")}</li>
              </ul>
            </>
          ),
        },
        {
          title: tr("Cookies et stockage du navigateur", "Cookies and browser storage"),
          body: (
            <p>
              {tr(
                "Nous utilisons uniquement des cookies nécessaires : ceux qui gardent votre session ouverte lorsque vous êtes connecté. Le stockage du navigateur garde vos projets locaux et vos préférences (langue, thème). Aucun cookie publicitaire ni de suivi entre sites.",
                "We only use necessary cookies: those that keep you signed in. Browser storage keeps your local projects and preferences (language, theme). No advertising or cross-site tracking cookies.",
              )}
            </p>
          ),
        },
        {
          title: tr("Durées de conservation", "Retention"),
          body: (
            <ul>
              <li>{tr("Compte et projets cloud : tant que le compte existe, puis suppression sur demande.", "Account and cloud projects: as long as the account exists, then deleted on request.")}</li>
              <li>{tr("Journaux d’erreurs techniques (sans données de recherche) : 90 jours.", "Technical error logs (no research data): 90 days.")}</li>
              <li>{tr("Contrôles de santé du service : 30 jours. Essais de codes d’accès de terrain : 30 jours.", "Service health checks: 30 days. Field access-code attempts: 30 days.")}</li>
              <li>{tr("Données locales : sur votre appareil, sous votre seul contrôle.", "Local data: on your device, under your sole control.")}</li>
            </ul>
          ),
        },
        {
          title: tr("Sécurité", "Security"),
          body: (
            <p>
              {tr(
                "Connexions chiffrées (HTTPS), contrôle d’accès par organisation et par rôle appliqué dans la base de données, fichiers privés accessibles par liens temporaires, double authentification obligatoire pour l’équipe d’administration.",
                "Encrypted connections (HTTPS), access control per organization and role enforced in the database, private files reachable only through temporary links, mandatory two-factor authentication for the administration team.",
              )}
            </p>
          ),
        },
        {
          title: tr("Vos droits", "Your rights"),
          body: (
            <>
              <p>
                {tr(
                  "Vous pouvez demander l’accès à vos données, leur rectification, leur effacement, leur portabilité, ou vous opposer à un traitement. Votre profil et votre téléphone se modifient aussi directement dans la page « Compte » de l’application. Écrivez-nous à ",
                  "You can ask to access, correct, delete or export your data, or object to its processing. Your profile and phone number can also be edited directly on the “Account” page of the app. Write to us at ",
                )}
                <ContactLink />.
              </p>
              <p>{tr("Vous pouvez aussi saisir l’autorité de protection des données de votre pays.", "You may also contact the data protection authority of your country.")}</p>
            </>
          ),
        },
        {
          title: tr("Contact et modifications", "Contact and changes"),
          body: (
            <p>
              {tr("Pour toute question sur ces règles : ", "For any question about this policy: ")}
              <ContactLink />.{" "}
              {tr(
                "Si ces règles changent, la date en haut de la page est mise à jour ; un changement important est signalé dans l’application.",
                "If this policy changes, the date at the top of the page is updated; any significant change is announced in the app.",
              )}
            </p>
          ),
        },
      ]}
    />
  );
}
