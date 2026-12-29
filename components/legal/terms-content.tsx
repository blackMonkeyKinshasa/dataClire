"use client";

import Link from "next/link";
import { ContactLink, LegalPage } from "@/components/legal/legal-page";
import { tr } from "@/lib/i18n";

export function TermsContent() {
  return (
    <LegalPage
      title={tr("Conditions d’utilisation", "Terms of service")}
      updated={tr("29 décembre 2026", "December 29, 2026")}
      intro={
        <p>
          {tr(
            "Ces conditions s’appliquent à l’utilisation de Moko, avec ou sans compte. En utilisant le service, vous les acceptez.",
            "These terms apply to the use of Moko, with or without an account. By using the service, you accept them.",
          )}
        </p>
      }
      sections={[
        {
          title: tr("Le service", "The service"),
          body: (
            <p>
              {tr(
                "Moko aide à importer, contrôler, nettoyer, analyser et exporter des données de recherche, et à organiser une collecte sur le terrain. Pendant la phase actuelle, le service est fourni gratuitement et peut évoluer, être interrompu ou modifié.",
                "Moko helps import, check, clean, analyse and export research data, and organize field data collection. During the current phase the service is provided free of charge and may change, be interrupted or modified.",
              )}
            </p>
          ),
        },
        {
          title: tr("Votre compte", "Your account"),
          body: (
            <p>
              {tr(
                "Vous vous connectez avec un code envoyé par e-mail ou avec Google. Vous êtes responsable de l’accès à votre messagerie et des actions faites depuis votre compte. Les propriétaires et administrateurs d’une organisation décident qui en est membre et avec quel rôle.",
                "You sign in with a code sent by email or with Google. You are responsible for access to your mailbox and for actions taken from your account. Owners and administrators of an organization decide who its members are and with which role.",
              )}
            </p>
          ),
        },
        {
          title: tr("Vos données et l’entraînement de nos modèles d’IA", "Your data and the training of our AI models"),
          body: (
            <>
              <p>
                {tr(
                  "Vous conservez tous les droits sur les données que vous importez ou collectez. En utilisant le service, vous autorisez Moko à utiliser les données enregistrées dans le cloud (projets, fiches de terrain, fichiers joints, rapports) pour faire fonctionner le service et pour entraîner et améliorer ses propres modèles d’intelligence artificielle. Ces données ne sont ni vendues ni cédées à des tiers.",
                  "You keep all rights to the data you import or collect. By using the service, you allow Moko to use the data stored in the cloud (projects, field records, attached files, reports) to run the service and to train and improve its own artificial intelligence models. This data is never sold or transferred to third parties.",
                )}
              </p>
              <p>
                {tr(
                  "Les projets gardés en mode local, qui ne quittent pas votre appareil, et les informations reçues de Google à la connexion ne servent jamais à cet entraînement. Le détail figure dans les ",
                  "Projects kept in local mode, which never leave your device, and the information received from Google at sign-in are never used for this training. Details are in the ",
                )}
                <Link className="text-cyan-700 underline underline-offset-2 dark:text-cyan-400" href="/confidentialite">
                  {tr("règles de confidentialité", "privacy policy")}
                </Link>
                .
              </p>
            </>
          ),
        },
        {
          title: tr("Vos responsabilités", "Your responsibilities"),
          body: (
            <ul>
              <li>{tr("Disposer du droit d’utiliser les données que vous importez, et des autorisations nécessaires (comité d’éthique, consentement des participants).", "Have the right to use the data you import, and the necessary approvals (ethics committee, participant consent).")}</li>
              <li>{tr("Informer les participants que leurs réponses peuvent servir à entraîner des modèles d’intelligence artificielle, et recueillir leur consentement lorsque la loi l’exige (données de santé, données d’enfants).", "Inform participants that their answers may be used to train artificial intelligence models, and obtain their consent where the law requires it (health data, children’s data).")}</li>
              <li>{tr("Protéger les données personnelles des participants : pseudonymiser quand c’est possible et ne partager l’accès qu’aux personnes qui en ont besoin.", "Protect participants’ personal data: pseudonymize when possible and give access only to those who need it.")}</li>
              <li>{tr("Ne pas utiliser le service pour des activités illégales, ni tenter d’en contourner la sécurité, d’accéder aux données d’autres organisations ou de le surcharger.", "Not use the service for illegal activities, nor try to bypass its security, access other organizations’ data or overload it.")}</li>
              <li>{tr("Vérifier les résultats avant de les publier : les calculs et contrôles automatiques aident, mais ne remplacent pas votre jugement scientifique.", "Check results before publishing them: automatic calculations and checks help, but do not replace your scientific judgement.")}</li>
            </ul>
          ),
        },
        {
          title: tr("Données locales et sauvegardes", "Local data and backups"),
          body: (
            <p>
              {tr(
                "En mode local, vos données ne sont que dans votre navigateur. Si vous videz ses données, changez d’appareil ou de navigateur, elles sont perdues. Exportez régulièrement vos projets importants ou envoyez-les dans le cloud.",
                "In local mode, your data exists only in your browser. If you clear its data or change device or browser, it is lost. Export your important projects regularly or send them to the cloud.",
              )}
            </p>
          ),
        },
        {
          title: tr("Disponibilité et responsabilité", "Availability and liability"),
          body: (
            <p>
              {tr(
                "Nous faisons de notre mieux pour que le service soit disponible et fiable, sans pouvoir le garantir. Le service est fourni « en l’état ». Dans les limites permises par la loi, nous ne sommes pas responsables des pertes de données, d’une indisponibilité ou des décisions prises à partir des résultats.",
                "We do our best to keep the service available and reliable, but cannot guarantee it. The service is provided “as is”. To the extent permitted by law, we are not liable for data loss, downtime or decisions made based on the results.",
              )}
            </p>
          ),
        },
        {
          title: tr("Suspension et fin", "Suspension and termination"),
          body: (
            <p>
              {tr(
                "Vous pouvez cesser d’utiliser le service et demander la suppression de votre compte à tout moment. Nous pouvons suspendre un compte qui enfreint ces conditions, après vous avoir prévenu sauf urgence (sécurité, abus).",
                "You can stop using the service and ask for your account to be deleted at any time. We may suspend an account that breaches these terms, after notifying you except in emergencies (security, abuse).",
              )}
            </p>
          ),
        },
        {
          title: tr("Modifications et contact", "Changes and contact"),
          body: (
            <p>
              {tr(
                "Ces conditions peuvent évoluer ; la date en haut de la page indique la dernière version. Pour toute question : ",
                "These terms may change; the date at the top of the page shows the latest version. For any question: ",
              )}
              <ContactLink />.
            </p>
          ),
        },
      ]}
    />
  );
}
