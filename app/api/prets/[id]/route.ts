import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { formatFCFA } from "@/lib/comptabilite"
import { amountBelowRepaidMessage, dateFromInput, loanInputSchema, sumAmounts } from "@/lib/prets"
import { loanInclude, resolveLenderName, serializeLoan, zodIssues } from "@/lib/prets-server"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })
  const loan = await prisma.loan.findUnique({ where: { id: params.id }, include: loanInclude })
  if (!loan) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 })
  return NextResponse.json(serializeLoan(loan))
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })

  const parsed = loanInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides", fields: zodIssues(parsed.error) }, { status: 400 })
  }
  try {
    const data = parsed.data
    const existing = await prisma.loan.findUnique({ where: { id: params.id }, include: { repayments: true } })
    if (!existing) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 })
    // Un prêt ne descend jamais sous le total déjà remboursé
    const repaid = sumAmounts(existing.repayments)
    if (data.amount < repaid) {
      const message = amountBelowRepaidMessage(repaid)
      return NextResponse.json({ error: message, fields: { amount: message } }, { status: 400 })
    }
    const lender = await resolveLenderName(data)
    if (!lender.ok) return NextResponse.json({ error: lender.error, fields: { lenderUserId: lender.error } }, { status: 400 })

    const loan = await prisma.loan.update({
      where: { id: params.id },
      data: {
        lenderType: data.lenderType,
        lenderUserId: lender.userId,
        lenderName: lender.name,
        amount: data.amount,
        date: dateFromInput(data.date),
        reason: data.reason,
        method: data.method,
        notes: data.notes,
      },
      include: loanInclude,
    })
    await prisma.activityLog.create({
      data: {
        userId: session.user.id,
        action: "UPDATE",
        entityType: "Loan",
        entityId: loan.id,
        description: `Prêt modifié : ${loan.lenderName}, ${formatFCFA(loan.amount)} (${loan.reason})`,
      },
    })
    return NextResponse.json(serializeLoan(loan))
  } catch (error) {
    console.error("[api/prets/:id PATCH]", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}

// Suppression : remboursements supprimés (cascade), dépenses liées détachées
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })
  try {
    const loan = await prisma.loan.findUnique({ where: { id: params.id }, include: { repayments: true } })
    if (!loan) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 })
    const [detached] = await prisma.$transaction([
      prisma.expense.updateMany({ where: { loanId: loan.id }, data: { loanId: null } }),
      prisma.loan.delete({ where: { id: loan.id } }),
    ])
    await prisma.activityLog.create({
      data: {
        userId: session.user.id,
        action: "DELETE",
        entityType: "Loan",
        entityId: loan.id,
        description: `Prêt supprimé : ${loan.lenderName}, ${formatFCFA(loan.amount)} (${loan.repayments.length} remboursement${loan.repayments.length > 1 ? "s" : ""} supprimé${loan.repayments.length > 1 ? "s" : ""}, ${detached.count} dépense${detached.count > 1 ? "s" : ""} détachée${detached.count > 1 ? "s" : ""})`,
      },
    })
    return NextResponse.json({ success: true, repaymentsDeleted: loan.repayments.length, expensesDetached: detached.count })
  } catch (error) {
    console.error("[api/prets/:id DELETE]", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
