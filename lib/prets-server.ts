import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/prisma"
import { loanTotals, type LoanInput } from "@/lib/prets"

// Lecture et sérialisation des prêts (serveur uniquement)

export const loanInclude = {
  repayments: { orderBy: { date: "asc" } },
  expenses: {
    select: { id: true, description: true, amount: true, date: true, category: true },
    orderBy: { date: "asc" },
  },
} satisfies Prisma.LoanInclude

export type LoanWithRelations = Prisma.LoanGetPayload<{ include: typeof loanInclude }>

export function serializeLoan(loan: LoanWithRelations) {
  const totals = loanTotals(loan)
  return {
    id: loan.id,
    lenderType: loan.lenderType,
    lenderUserId: loan.lenderUserId,
    lenderName: loan.lenderName,
    amount: loan.amount,
    date: loan.date.toISOString(),
    reason: loan.reason,
    method: loan.method,
    notes: loan.notes,
    createdAt: loan.createdAt.toISOString(),
    repaid: totals.repaid,
    remaining: totals.remaining,
    status: totals.status,
    repayments: loan.repayments.map((r) => ({
      id: r.id,
      amount: r.amount,
      date: r.date.toISOString(),
      method: r.method,
      note: r.note,
    })),
    expenses: loan.expenses.map((e) => ({
      id: e.id,
      description: e.description,
      amount: e.amount,
      date: e.date.toISOString(),
      category: e.category,
    })),
  }
}
export type SerializedLoan = ReturnType<typeof serializeLoan>

// Nom affiché du prêteur : recopié depuis l'utilisateur pour un associé
export async function resolveLenderName(input: LoanInput): Promise<{ ok: true; name: string; userId: string | null } | { ok: false; error: string }> {
  if (input.lenderType === "tiers") return { ok: true, name: (input.lenderName ?? "").trim(), userId: null }
  const user = await prisma.user.findUnique({
    where: { id: input.lenderUserId ?? "" },
    select: { id: true, firstName: true, lastName: true, role: true },
  })
  if (!user || user.role !== "admin") return { ok: false, error: "Associé introuvable" }
  return { ok: true, name: `${user.firstName} ${user.lastName}`.trim(), userId: user.id }
}

export function zodIssues(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form")
    if (!fields[key]) fields[key] = issue.message
  }
  return fields
}
