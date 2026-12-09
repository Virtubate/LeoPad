"use client";

import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      className="btn-ghost"
      onClick={async () => {
        await postJson("/api/auth/logout", {});
        router.push("/");
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
