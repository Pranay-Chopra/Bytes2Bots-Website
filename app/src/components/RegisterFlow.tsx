"use client";

import { useState } from "react";
import { RegisterForm } from "@/components/RegisterForm";
import { RegistrationSuccess } from "@/components/RegistrationSuccess";
import type { FeeQuote } from "@/lib/payments/pricing";
import type { RegisteredTeam } from "@/lib/registration/types";

/** `paid` is false for teams waiting for IEEE RAS approval. */
export type Registration = {
  registered: RegisteredTeam;
  fee: FeeQuote;
  paid: boolean;
};

export function RegisterFlow() {
  const [result, setResult] = useState<Registration | null>(null);

  if (result) {
    return <RegistrationSuccess {...result} />;
  }

  return <RegisterForm onSuccess={setResult} />;
}
