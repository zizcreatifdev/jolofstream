"use client"

import { useCallback, useEffect, useState } from "react"
import { Eye, Landmark, Pencil, PlusCircle, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { formatFCFA } from "@/lib/comptabilite"
import { LOAN_STATUSES } from "@/lib/prets"
import { PretForm, type LoanFormInitial } from "@/components/admin/comptabilite/pret-form"
import { PretDetail } from "@/components/admin/comptabilite/pret-detail"
import { LoanStatusBadge, formatDateFr, type LoanRow } from "@/components/admin/comptabilite/prets-shared"

type Debts = { total: number; byLender: Array<{ key: string; name: string; remaining: number }> }
type Lender = { key: string; name: string }

// Comptabilité > Prêts et avances : dettes envers les associés et les tiers.
// Ni recettes ni dépenses : rien ici ne modifie le bénéfice ni la marge.
export function PretsTab({ onChanged }: { onChanged: () => void }) {
  const [loans, setLoans] = useState<LoanRow[]>([])
  const [debts, setDebts] = useState<Debts>({ total: 0, byLender: [] })
  const [lenders, setLenders] = useState<Lender[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState("")
  const [lender, setLender] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<LoanFormInitial | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detailLoan, setDetailLoan] = useState<LoanRow | null>(null)
  const [deleting, setDeleting] = useState<LoanRow | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    const params = new URLSearchParams()
    if (status) params.set("status", status)
    if (lender) params.set("lender", lender)
    if (from) params.set("from", from)
    if (to) params.set("to", to)
    try {
      const r = await fetch(`/api/prets?${params}`, { cache: "no-store" })
      if (!r.ok) throw new Error("Erreur de chargement")
      const data = (await r.json()) as { loans: LoanRow[]; debts: Debts; lenders: Lender[] }
      setLoans(data.loans)
      setDebts(data.debts)
      setLenders(data.lenders)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de chargement")
    } finally {
      setLoading(false)
    }
  }, [status, lender, from, to])

  useEffect(() => {
    void load()
  }, [load])

  const refresh = () => {
    void load()
    onChanged()
  }

  const openDetail = (loan: LoanRow) => {
    setDetailLoan(loan)
    setDetailId(loan.id)
  }

  const confirmDelete = async () => {
    if (!deleting) return
    setDeleteBusy(true)
    try {
      const r = await fetch(`/api/prets/${deleting.id}`, { method: "DELETE" })
      const data = await r.json().catch(() => null)
      if (!r.ok) {
        setNotice(data?.error ?? "Suppression impossible.")
        return
      }
      setNotice(
        `Prêt supprimé. ${data.repaymentsDeleted} remboursement${data.repaymentsDeleted > 1 ? "s" : ""} supprimé${data.repaymentsDeleted > 1 ? "s" : ""}, ${data.expensesDetached} dépense${data.expensesDetached > 1 ? "s" : ""} conservée${data.expensesDetached > 1 ? "s" : ""} et détachée${data.expensesDetached > 1 ? "s" : ""}.`
      )
      refresh()
    } finally {
      setDeleteBusy(false)
      setDeleting(null)
    }
  }

  const actions = (loan: LoanRow) => (
    <div className="flex justify-end gap-1">
      <Button type="button" variant="ghost" size="sm" className="min-h-[44px] min-w-[44px]" onClick={() => openDetail(loan)} aria-label={`Voir le prêt de ${loan.lenderName} du ${formatDateFr(loan.date)}`}>
        <Eye className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-[44px] min-w-[44px]"
        onClick={() => {
          setEditing(loan)
          setFormOpen(true)
        }}
        aria-label={`Modifier le prêt de ${loan.lenderName} du ${formatDateFr(loan.date)}`}
      >
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-[44px] min-w-[44px] text-zinc-600 hover:text-red-700"
        onClick={() => setDeleting(loan)}
        aria-label={`Supprimer le prêt de ${loan.lenderName} du ${formatDateFr(loan.date)}`}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  )

  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-600">
        Un prêt reçu et son remboursement ne sont ni des recettes ni des dépenses : enregistrez ici l&apos;argent avancé à
        l&apos;entreprise et ce qu&apos;elle rend.
      </p>

      <section aria-labelledby="dettes-title" className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="dettes-title" className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Dettes envers associés et tiers
            </h2>
            <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-900">{loading ? "..." : formatFCFA(debts.total)}</p>
            <p className="mt-1 text-xs font-medium text-zinc-600">N&apos;entre pas dans le bénéfice</p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-700">
            <Landmark className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>
        {debts.byLender.length > 0 && (
          <ul className="mt-4 space-y-1 border-t border-zinc-100 pt-3 text-sm" aria-label="Détail par prêteur">
            {debts.byLender.map((d) => (
              <li key={d.key} className="flex items-center justify-between gap-3">
                <span className="truncate text-zinc-700">{d.name}</span>
                <span className="shrink-0 font-semibold text-zinc-900">{formatFCFA(d.remaining)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end">
        <div>
          <label htmlFor="prets-status" className="block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Statut
          </label>
          <Select value={status || "_all"} onValueChange={(v) => setStatus(v === "_all" ? "" : v)}>
            <SelectTrigger id="prets-status" className="mt-1 h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">Tous</SelectItem>
              <SelectItem value="en_cours">{LOAN_STATUSES.en_cours}</SelectItem>
              <SelectItem value="rembourse">{LOAN_STATUSES.rembourse}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label htmlFor="prets-lender" className="block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Prêteur
          </label>
          <Select value={lender || "_all"} onValueChange={(v) => setLender(v === "_all" ? "" : v)}>
            <SelectTrigger id="prets-lender" className="mt-1 h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">Tous</SelectItem>
              {lenders.map((l) => (
                <SelectItem key={l.key} value={l.key}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label htmlFor="prets-from" className="block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Du
          </label>
          <Input id="prets-from" type="date" className="mt-1 h-11" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label htmlFor="prets-to" className="block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Au
          </label>
          <Input id="prets-to" type="date" className="mt-1 h-11" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditing(null)
            setFormOpen(true)
          }}
          className="min-h-[44px] bg-[#C8151B] text-white hover:bg-[#a01015]"
        >
          <PlusCircle className="mr-1.5 h-4 w-4" aria-hidden="true" /> Nouveau prêt
        </Button>
      </div>

      <div aria-live="polite">
        {notice && <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      </div>
      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {loading ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : loans.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white py-10 text-center text-sm text-zinc-600">
          Aucun prêt pour ces filtres.
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-xl border border-zinc-200 bg-white md:block">
            <Table>
              <caption className="sr-only">Prêts et avances</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Prêteur</TableHead>
                  <TableHead>Motif</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead className="text-right">Remboursé</TableHead>
                  <TableHead className="text-right">Reste dû</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loans.map((loan) => (
                  <TableRow key={loan.id}>
                    <TableCell className="whitespace-nowrap text-sm text-zinc-700">{formatDateFr(loan.date)}</TableCell>
                    <TableCell className="text-sm text-zinc-900">{loan.lenderName}</TableCell>
                    <TableCell className="text-sm text-zinc-700">
                      {loan.reason}
                      {loan.expenses.length > 0 && (
                        <span className="block text-xs text-zinc-500">
                          {loan.expenses.length} dépense{loan.expenses.length > 1 ? "s" : ""} liée{loan.expenses.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-medium text-zinc-900">{formatFCFA(loan.amount)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right text-zinc-700">{formatFCFA(loan.repaid)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-semibold text-zinc-900">{formatFCFA(loan.remaining)}</TableCell>
                    <TableCell>
                      <LoanStatusBadge status={loan.status} />
                    </TableCell>
                    <TableCell>{actions(loan)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <ul className="space-y-3 md:hidden" aria-label="Prêts et avances">
            {loans.map((loan) => (
              <li key={loan.id} className="rounded-xl border border-zinc-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-900">{loan.lenderName}</p>
                    <p className="text-sm text-zinc-600">{loan.reason}</p>
                    <p className="text-xs text-zinc-500">{formatDateFr(loan.date)}</p>
                  </div>
                  <LoanStatusBadge status={loan.status} />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-zinc-500">Montant</dt>
                    <dd className="font-medium text-zinc-900">{formatFCFA(loan.amount)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Remboursé</dt>
                    <dd className="text-zinc-700">{formatFCFA(loan.repaid)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Reste dû</dt>
                    <dd className="font-semibold text-zinc-900">{formatFCFA(loan.remaining)}</dd>
                  </div>
                </dl>
                <div className="mt-2 border-t border-zinc-100 pt-2">{actions(loan)}</div>
              </li>
            ))}
          </ul>
        </>
      )}

      <PretForm open={formOpen} onOpenChange={setFormOpen} initial={editing} onSaved={refresh} />

      <PretDetail
        loan={detailLoan}
        open={detailId !== null}
        onOpenChange={(v) => {
          if (!v) setDetailId(null)
        }}
        onChanged={(updated) => {
          setDetailLoan(updated)
          refresh()
        }}
      />

      <Dialog open={deleting !== null} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer ce prêt ?</DialogTitle>
            <DialogDescription>
              {deleting
                ? `Prêt de ${deleting.lenderName} (${formatFCFA(deleting.amount)}). ${
                    deleting.repayments.length === 1
                      ? "Son remboursement sera supprimé. "
                      : deleting.repayments.length > 1
                        ? `Ses ${deleting.repayments.length} remboursements seront supprimés. `
                        : ""
                  }${
                    deleting.expenses.length === 1
                      ? "La dépense liée est conservée et détachée."
                      : deleting.expenses.length > 1
                        ? `Les ${deleting.expenses.length} dépenses liées sont conservées et détachées.`
                        : ""
                  }`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleting(null)} disabled={deleteBusy} className="min-h-[44px]">
              Annuler
            </Button>
            <Button type="button" onClick={() => void confirmDelete()} disabled={deleteBusy} className="min-h-[44px] bg-red-600 text-white hover:bg-red-700">
              {deleteBusy ? "Suppression..." : "Supprimer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
