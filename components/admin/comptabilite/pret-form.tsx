"use client"

import { useEffect, useState } from "react"

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import {
  LENDER_NAME_MAX,
  LENDER_TYPES,
  LENDER_TYPE_KEYS,
  LOAN_METHODS,
  LOAN_METHOD_KEYS,
  LOAN_NOTES_MAX,
  LOAN_REASON_MAX,
  dateToInput,
  type LenderType,
  type LoanMethod,
} from "@/lib/prets"

export type LoanFormInitial = {
  id: string
  lenderType: string
  lenderUserId: string | null
  lenderName: string
  amount: number
  date: string
  reason: string
  method: string
  notes: string | null
  repaid: number
}

type UserOption = { id: string; firstName: string; lastName: string }

type FormState = {
  lenderType: LenderType
  lenderUserId: string
  lenderName: string
  amount: string
  date: string
  reason: string
  method: LoanMethod
  notes: string
}

function emptyForm(): FormState {
  return {
    lenderType: "associe",
    lenderUserId: "",
    lenderName: "",
    amount: "",
    date: dateToInput(new Date()),
    reason: "",
    method: "wave",
    notes: "",
  }
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="text-xs text-red-600">
      {message}
    </p>
  )
}

// Création ou modification d'un prêt (associé : liste des admins ; tiers : nom libre)
export function PretForm({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  initial?: LoanFormInitial | null
  onSaved: () => void
}) {
  const [form, setForm] = useState<FormState>(emptyForm())
  const [users, setUsers] = useState<UserOption[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const isEdit = Boolean(initial)

  useEffect(() => {
    if (!open) return
    setErrors({})
    setServerError(null)
    setForm(
      initial
        ? {
            lenderType: (initial.lenderType as LenderType) ?? "tiers",
            lenderUserId: initial.lenderUserId ?? "",
            lenderName: initial.lenderType === "tiers" ? initial.lenderName : "",
            amount: String(Math.round(initial.amount)),
            date: dateToInput(initial.date),
            reason: initial.reason,
            method: (initial.method as LoanMethod) ?? "autre",
            notes: initial.notes ?? "",
          }
        : emptyForm()
    )
    fetch("/api/users", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setUsers(Array.isArray(data) ? data : []))
      .catch(() => setUsers([]))
  }, [open, initial])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: "" }))
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    const amount = Number(form.amount)
    if (!form.amount || !Number.isInteger(amount) || amount <= 0) local.amount = "Montant entier supérieur à 0"
    else if (initial && amount < initial.repaid) local.amount = `Le montant ne peut pas être inférieur au total déjà remboursé (${new Intl.NumberFormat("fr-FR").format(initial.repaid)} FCFA).`
    if (form.lenderType === "associe" && !form.lenderUserId) local.lenderUserId = "Choisissez l'associé"
    if (form.lenderType === "tiers" && !form.lenderName.trim()) local.lenderName = "Nom du prêteur requis"
    if (!form.reason.trim()) local.reason = "Motif requis"
    if (!form.date) local.date = "Date requise"
    if (Object.keys(local).length) {
      setErrors(local)
      return
    }
    setSubmitting(true)
    setServerError(null)
    try {
      const r = await fetch(isEdit ? `/api/prets/${initial?.id}` : "/api/prets", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lenderType: form.lenderType,
          lenderUserId: form.lenderType === "associe" ? form.lenderUserId : null,
          lenderName: form.lenderType === "tiers" ? form.lenderName : null,
          amount,
          date: form.date,
          reason: form.reason,
          method: form.method,
          notes: form.notes,
        }),
      })
      const data = await r.json().catch(() => null)
      if (!r.ok) {
        if (data?.fields) setErrors(data.fields)
        setServerError(data?.error ?? "Échec de l'enregistrement.")
        return
      }
      onSaved()
      onOpenChange(false)
    } catch {
      setServerError("Connexion impossible.")
    } finally {
      setSubmitting(false)
    }
  }

  const describedBy = (key: string) => (errors[key] ? `pret-${key}-error` : undefined)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader className="border-b border-zinc-200 pb-4">
          <SheetTitle>{isEdit ? "Modifier le prêt" : "Nouveau prêt"}</SheetTitle>
          <SheetDescription>Argent avancé à l&apos;entreprise par un associé ou un tiers.</SheetDescription>
        </SheetHeader>

        <form onSubmit={onSubmit} className="flex flex-1 flex-col gap-5 py-4" noValidate>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-zinc-900">Type de prêteur *</legend>
            <div className="grid grid-cols-2 gap-2">
              {LENDER_TYPE_KEYS.map((k) => (
                <label
                  key={k}
                  className={cn(
                    "flex min-h-[44px] cursor-pointer items-center justify-center rounded-md border px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-[#C8151B] focus-within:ring-offset-2",
                    form.lenderType === k ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 bg-white text-zinc-800"
                  )}
                >
                  <input
                    type="radio"
                    name="pret-lender-type"
                    value={k}
                    checked={form.lenderType === k}
                    onChange={() => set("lenderType", k)}
                    className="sr-only"
                  />
                  {LENDER_TYPES[k]}
                </label>
              ))}
            </div>
          </fieldset>

          {form.lenderType === "associe" ? (
            <div className="space-y-1.5">
              <Label htmlFor="pret-user">Associé *</Label>
              <Select value={form.lenderUserId || undefined} onValueChange={(v) => set("lenderUserId", v)}>
                <SelectTrigger
                  id="pret-user"
                  className="h-11"
                  aria-invalid={Boolean(errors.lenderUserId)}
                  aria-describedby={describedBy("lenderUserId")}
                >
                  <SelectValue placeholder="Choisir un associé" />
                </SelectTrigger>
                <SelectContent>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.firstName} {u.lastName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError id="pret-lenderUserId-error" message={errors.lenderUserId} />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="pret-name">Nom du prêteur *</Label>
              <Input
                id="pret-name"
                className="h-11"
                value={form.lenderName}
                maxLength={LENDER_NAME_MAX}
                placeholder="Comptable, M. Ndiaye"
                onChange={(e) => set("lenderName", e.target.value)}
                aria-invalid={Boolean(errors.lenderName)}
                aria-describedby={describedBy("lenderName")}
              />
              <FieldError id="pret-lenderName-error" message={errors.lenderName} />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pret-amount">Montant (FCFA) *</Label>
              <Input
                id="pret-amount"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                className="h-11"
                value={form.amount}
                onChange={(e) => set("amount", e.target.value)}
                aria-invalid={Boolean(errors.amount)}
                aria-describedby={describedBy("amount")}
              />
              <FieldError id="pret-amount-error" message={errors.amount} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pret-date">Date *</Label>
              <Input
                id="pret-date"
                type="date"
                className="h-11"
                value={form.date}
                onChange={(e) => set("date", e.target.value)}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={describedBy("date")}
              />
              <FieldError id="pret-date-error" message={errors.date} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pret-reason">Motif *</Label>
            <Input
              id="pret-reason"
              className="h-11"
              value={form.reason}
              maxLength={LOAN_REASON_MAX}
              placeholder="Avance pour achat de câbles"
              onChange={(e) => set("reason", e.target.value)}
              aria-invalid={Boolean(errors.reason)}
              aria-describedby={describedBy("reason")}
            />
            <FieldError id="pret-reason-error" message={errors.reason} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pret-method">Moyen *</Label>
            <Select value={form.method} onValueChange={(v) => set("method", v as LoanMethod)}>
              <SelectTrigger id="pret-method" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOAN_METHOD_KEYS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {LOAN_METHODS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pret-notes">Notes</Label>
            <Textarea
              id="pret-notes"
              rows={3}
              value={form.notes}
              maxLength={LOAN_NOTES_MAX}
              onChange={(e) => set("notes", e.target.value)}
            />
          </div>

          {serverError && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {serverError}
            </p>
          )}

          <div className="mt-auto flex items-center justify-end gap-3 border-t border-zinc-200 pt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting} className="min-h-[44px]">
              Annuler
            </Button>
            <Button type="submit" disabled={submitting} className="min-h-[44px] bg-[#C8151B] text-white hover:bg-[#a01015]">
              {submitting ? "Enregistrement..." : isEdit ? "Enregistrer" : "Ajouter le prêt"}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  )
}
