"use client";

import { useState } from "react";
import { RegisterForm } from "@/components/RegisterForm";
import { RegistrationSuccess } from "@/components/RegistrationSuccess";
import type { RegistrationResult } from "@/lib/registration/types";

export function RegisterFlow() {
  const [result, setResult] = useState<RegistrationResult | null>(null);

  if (result) {
    return <RegistrationSuccess data={result} />;
  }

  return <RegisterForm onSuccess={setResult} />;
}
