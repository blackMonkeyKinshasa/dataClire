import { redirect } from "next/navigation";

/** Connexion et inscription partagent désormais une seule page. */
export default function SignupPage() {
  redirect("/login");
}
