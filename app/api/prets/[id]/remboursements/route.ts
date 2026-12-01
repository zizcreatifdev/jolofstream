import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { formatFCFA } from "@/lib/comptabilite"
import { dateFromInput, loanTotals, repaymentExceedsMessage, repaymentInputSchema } from "@/lib/prets"
import { loanInclude, serializeLoan, zodIssues } from "@/lib/prets-server"

export const dynamic = "force-dynamic"

class ExceedsError extends Error {}

// Remboursement : jamais au-delà du reste dû (contrôle refait dans la
// transaction, au moment de l'écriture)
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })

  const parsed = repaymentInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides", fields: zodIssues(parsed.error) }, { status: 400 })
  }
  const data = parsed.data
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const loan = await tx.loan.findUnique({ where: { id: params.id }, include: { repayments: true } })
        if (!loan) return null
        const { remaining } = loanTotals(loan)
        if (data.amount > remaining) throw new ExceedsError(repaymentExceedsMessage(remaining))
        await tx.loanRepayment.create({
          data: {
            loanId: loan.id,
            amount: data.amount,
            date: dateFromInput(data.date),
            method: data.method,
            note: data.note,
            createdBy: session.user.id,
          },
        })
        return loan
      },
      { isolationLevel: "Serializable" }
    )
    if (!result) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 })

    const loan = await prisma.loan.findUniqueOrThrow({ where: { id: params.id }, include: loanInclude })
    const serialized = serializeLoan(loan)
    await prisma.activityLog.create({
      data: {
        userId: session.user.id,
        action: "UPDATE",
        entityType: "Loan",
        entityId: loan.id,
        description: `Remboursement de ${formatFCFA(data.amount)} à ${loan.lenderName} (reste dû : ${formatFCFA(serialized.remaining)})`,
      },
    })
    return NextResponse.json(serialized, { status: 201 })
  } catch (error) {
    if (error instanceof ExceedsError) {
      return NextResponse.json({ error: error.message, fields: { amount: error.message } }, { status: 400 })
    }
    console.error("[api/prets/:id/remboursements POST]", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
