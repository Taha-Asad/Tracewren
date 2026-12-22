"use client";

import React from "react";
import { TextInput } from "@mantine/core";

export interface StepUpCodeInputProps {
  value: string;
  onChange: (code: string) => void;
  /** Why the code is needed, shown under the label (FR-1.3c privileged owner action). */
  description?: string;
  disabled?: boolean;
}

/** 6-digit authenticator code for the FR-1.3c 10-minute step-up. Digits only, one-time-code autofill. */
export function StepUpCodeInput({ value, onChange, description, disabled }: StepUpCodeInputProps) {
  return (
    <TextInput
      label="Authenticator code"
      description={description ?? "This action needs a fresh code from your authenticator app."}
      placeholder="123456"
      required
      disabled={disabled}
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value.replace(/\D/g, "").slice(0, 6))}
      styles={{ input: { letterSpacing: "0.2em", fontVariantNumeric: "tabular-nums" } }}
    />
  );
}
