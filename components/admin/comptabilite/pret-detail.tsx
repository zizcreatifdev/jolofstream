"use client"

import { useEffect, useState } from "react"
import { Trash2 } from "lucide-react"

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { EXPENSE_CATEGORIES_LABELS, formatFCFA } from "@/lib/comptabilite"
import {
  LENDER_TYPES,
  LOAN_METHODS,
  LOAN_METHOD_KEYS,
  REPAYMENT_NOTE_MAX,
  dateToInput,
  repaymentExceedsMessage,
  type LoanMethod,
} from "@/lib/prets"
import { LoanStatusBadge, formatDateFr, type LoanRow } from "@/components/admin/comptabilite/prets-shared"

// Détail d'un prêt : remboursements, enregistrement d'un remboursement
// (montant pré-rempli avec le reste dû) et dépenses payées avec l'avance
export function PretDetail({
  loan,
  open,
  onOpenChange,
  onChanged,
}: {
  loan: LoanRow | null
  open: boolean
  onOpenChange: (v: boolean) => void
  onChanged: (loan: LoanRow) => void
}) {
  const [amount, setAmount] = useState("")
  const [date, setDate] = useState(dateToInput(new Date()))
  const [method, setMethod] = useState<LoanMethod>("wave")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !loan) return
    setAmount(loan.remaining > 0 ? String(loan.remaining) : "")
    setDate(dateToInput(new Date()))
    setMethod("wave")
    setNote("")
    setError(null)
    setConfirmDelete(null)
    // Réinitialisation seulement à l'ouverture ou au changement de prêt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loan?.id])

  if (!loan) return null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage(null)
    const value = Number(amount)
    if (!amount || !Number.isInteger(value) || value <= 0) {
      setError("Montant entier supérieur à 0")
      return
    }
    if (value > loan.remaining) {
      setError(repaymentExceedsMessage(loan.remaining))
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const r = await fetch(`/api/prets/${loan.id}/remboursements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: value, date, method, note }),
      })
      const data = await r.json().catch(() => null)
      if (!r.ok) {
        setError(data?.error ?? "Échec de l'enregistrement.")
        return
      }
      const updated = data as LoanRow
      onChanged(updated)
      setAmount(updated.remaining > 0 ? String(updated.remaining) : "")
      setNote("")
      setMessage(
        updated.remaining > 0
          ? `Remboursement enregistré. Reste dû : ${formatFCFA(updated.remaining)}.`
          : "Remboursement enregistré. Le prêt est entièrement remboursé."
      )
    } catch {
      setError("Connexion impossible.")
    } finally {
      setSubmitting(false)
    }
  }

  const removeRepayment = async (id: string) => {
    setMessage(null)
    setError(null)
    try {
      const r = await fetch(`/api/prets/${loan.id}/remboursements/${id}`, { method: "DELETE" })
      const data = await r.json().catch(() => null)
      if (!r.ok) {
        setError(data?.error ?? "Annulation impossible.")
        return
      }
      onChanged(data as LoanRow)
      setAmount(String((data as LoanRow).remaining))
      setMessage("Remboursement annulé.")
    } catch {
      setError("Connexion impossible.")
    } finally {
      setConfirmDelete(null)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-lg">
        <SheetHeader className="border-b border-zinc-200 pb-4">
          <SheetTitle>Prêt de {loan.lenderName}</SheetTitle>
          <SheetDescription>
            {LENDER_TYPES[loan.lenderType as keyof typeof LENDER_TYPES] ?? loan.lenderType} · {loan.reason}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-6 py-4">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs uppercase tracking-wider text-zinc-500">Montant</dt>
              <dd className="font-semibold text-zinc-900">{formatFCFA(loan.amount)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-zinc-500">Date</dt>
              <dd className="text-zinc-900">{formatDateFr(loan.date)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-zinc-500">Remboursé</dt>
              <dd className="text-zinc-900">{formatFCFA(loan.repaid)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-zinc-500">Reste dû</dt>
              <dd className="font-semibold text-zinc-900">{formatFCFA(loan.remaining)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-zinc-500">Moyen</dt>
              <dd className="text-zinc-900">{LOAN_METHODS[loan.method as LoanMethod] ?? loan.method}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-zinc-500">Statut</dt>
              <dd>
                <LoanStatusBadge status={loan.status} />
              </dd>
            </div>
            {loan.notes && (
              <div className="col-span-2">
                <dt className="text-xs uppercase tracking-wider text-zinc-500">Notes</dt>
                <dd className="whitespace-pre-line text-zinc-700">{loan.notes}</dd>
              </div>
            )}
          </dl>

          <section aria-labelledby="pret-remb-title" className="space-y-3">
            <h3 id="pret-remb-title" className="text-sm font-semibold text-zinc-900">
              Remboursements
            </h3>
            {loan.repayments.length === 0 ? (
              <p className="text-sm text-zinc-500">Aucun remboursement pour l&apos;instant.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                {loan.repayments.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <div>
                      <p className="font-medium text-zinc-900">{formatFCFA(r.amount)}</p>
                      <p className="text-xs text-zinc-500">
                        {formatDateFr(r.date)} · {LOAN_METHODS[r.method as LoanMethod] ?? r.method}
                        {r.note ? ` · ${r.note}` : ""}
                      </p>
                    </div>
                    {confirmDelete === r.id ? (
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => setConfirmDelete(null)}>
                          Garder
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-[44px] bg-red-600 text-white hover:bg-red-700"
                          onClick={() => void removeRepayment(r.id)}
                        >
                          Confirmer l&apos;annulation
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-[44px] min-w-[44px] text-zinc-600 hover:text-red-700"
                        onClick={() => setConfirmDelete(r.id)}
                        aria-label={`Annuler le remboursement de ${formatFCFA(r.amount)} du ${formatDateFr(r.date)}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div aria-live="polite">
            {message && <p className="text-sm font-medium text-emerald-700">{message}</p>}
          </div>

          {loan.remaining > 0 && (
            <form onSubmit={submit} className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4" noValidate>
              <h3 className="text-sm font-semibold text-zinc-900">Enregistrer un remboursement</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="remb-amount">Montant (FCFA) *</Label>
                  <Input
                    id="remb-amount"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    max={loan.remaining}
                    className="h-11 bg-white"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value)
                      setError(null)
                    }}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? "remb-error" : "remb-hint"}
                  />
                  <p id="remb-hint" className="text-xs text-zinc-500">
                    Reste dû : {formatFCFA(loan.remaining)}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="remb-date">Date *</Label>
                  <Input id="remb-date" type="date" className="h-11 bg-white" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="remb-method">Moyen *</Label>
                <Select value={method} onValueChange={(v) => setMethod(v as LoanMethod)}>
                  <SelectTrigger id="remb-method" className="h-11 bg-white">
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
                <Label htmlFor="remb-note">Note</Label>
                <Input
                  id="remb-note"
                  className="h-11 bg-white"
                  value={note}
                  maxLength={REPAYMENT_NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
              {error && (
                <p id="remb-error" role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}
              <div className="flex justify-end">
                <Button type="submit" disabled={submitting} className="min-h-[44px] bg-[#C8151B] text-white hover:bg-[#a01015]">
                  {submitting ? "Enregistrement..." : "Enregistrer le remboursement"}
                </Button>
              </div>
            </form>
          )}
          {loan.remaining <= 0 && error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}

          <section aria-labelledby="pret-dep-title" className="space-y-3">
            <h3 id="pret-dep-title" className="text-sm font-semibold text-zinc-900">
              Dépenses payées avec cette avance
            </h3>
            {loan.expenses.length === 0 ? (
              <p className="text-sm text-zinc-500">Aucune dépense liée.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                {loan.expenses.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-zinc-900">{e.description}</p>
                      <p className="text-xs text-zinc-500">
                        {formatDateFr(e.date)} · {EXPENSE_CATEGORIES_LABELS[e.category] ?? e.category}
                      </p>
                    </div>
                    <span className="shrink-0 font-medium text-zinc-900">{formatFCFA(e.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}
