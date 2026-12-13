import { redirect } from "next/navigation";

export default function ApplicationProfilePage() {
  redirect("/settings?s=answers");
}
