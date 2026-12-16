"use client";

import { useState } from "react";
import { Chip, QuietButton, SectionLabel, focusRing } from "@/components/add-card/flow-ui";
import { GRADER_CHOICES, GRADE_NUMBER_CHOICES } from "@/lib/scan/confirm";
import type { ScanGrade } from "@/lib/scan/match";
import { TYPE_CERT_COPY, applyTypedCert } from "@/lib/scan/type-cert";

/**
 * "Type the cert number" on a slab whose label didn't read. The collector types the number and
 * picks the grader and grade. Nothing leaves the phone.
 */
export function TypeCert({ grade, onSave }: { grade: ScanGrade | null; onSave: (grade: ScanGrade) => void }) {
  const [open, setOpen] = useState(false);
  const [cert, setCert] = useState("");
  const [company, setCompany] = useState(grade?.company ?? "");
  const [number, setNumber] = useState(grade?.number ?? "");
  if (!open) {
    return (
      <div className="flex justify-center">
        <QuietButton onClick={() => setOpen(true)}>{TYPE_CERT_COPY.link}</QuietButton>
      </div>
    );
  }
  const next = applyTypedCert({ grade }, { cert, company, grade: number });
  return (
    <div data-slot="type-cert" className="space-y-4">
      <div>
        <label htmlFor="scan-cert" className="text-sm font-medium">
          {TYPE_CERT_COPY.cert}
        </label>
        <input
          id="scan-cert"
          value={cert}
          inputMode="numeric"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder={TYPE_CERT_COPY.hint}
          onChange={(event) => setCert(event.target.value)}
          className={`mt-2 h-11 w-full rounded-xl border border-zinc-300 bg-transparent px-3 font-mono text-sm tabular-nums outline-none dark:border-white/20 ${focusRing}`}
        />
      </div>
      <div>
        <SectionLabel>{TYPE_CERT_COPY.grader}</SectionLabel>
        <div role="group" aria-label={TYPE_CERT_COPY.grader} className="flex flex-wrap gap-2">
          {GRADER_CHOICES.map((choice) => (
            <Chip key={choice} selected={company === choice} onClick={() => setCompany(choice)} className="min-w-11 justify-center font-mono">
              {choice}
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <SectionLabel>{TYPE_CERT_COPY.grade}</SectionLabel>
        <div role="group" aria-label={TYPE_CERT_COPY.grade} className="flex flex-wrap gap-2">
          {GRADE_NUMBER_CHOICES.map((choice) => (
            <Chip key={choice} selected={number === choice} onClick={() => setNumber(choice)} className="min-w-11 justify-center font-mono tabular-nums">
              {choice}
            </Chip>
          ))}
        </div>
      </div>
      <button
        type="button"
        disabled={!next?.grade}
        onClick={() => next?.grade && onSave(next.grade)}
        className={`inline-flex min-h-11 items-center rounded-full bg-violet-600 px-5 text-sm font-semibold text-white disabled:opacity-40 ${focusRing}`}
      >
        {TYPE_CERT_COPY.save}
      </button>
    </div>
  );
}
