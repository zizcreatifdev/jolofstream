import { cn } from "@/lib/utils"
import { LOAN_STATUSES, type LoanStatus } from "@/lib/prets"

// Types et petits éléments partagés par l'onglet Prêts et avances

export type LoanRow = {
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
  remaining: number
  status: LoanStatus
  repayments: Array<{ id: string; amount: number; date: string; method: string; note: string | null }>
  expenses: Array<{ id: string; description: string; amount: number; date: string; category: string }>
}

export function formatDateFr(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "-"
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(d)
}

export function LoanStatusBadge({ status }: { status: LoanStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium",
        status === "rembourse" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"
      )}
    >
      {LOAN_STATUSES[status]}
    </span>
  )
}
