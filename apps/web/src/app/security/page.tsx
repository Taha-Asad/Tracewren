import { SecurityPage } from "@/components/security/SecurityPage";

export const metadata = { title: "Security: what we can and cannot read", description: "How reports are sealed, what stays readable to us, who holds which key, and what we cannot protect you from." };

export default function Page() {
  return <SecurityPage />;
}
