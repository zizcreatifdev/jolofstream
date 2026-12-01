import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { formatFCFA } from "@/lib/comptabilite"
import { loanInclude, serializeLoan } from "@/lib/prets-server"

export const dynamic = "force-dynamic"

// Annulation d'un remboursement saisi par erreur
export async function DELETE(_req: NextRequest, { params }: { params: { id: string; rid: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })
  try {
    const repayment = await prisma.loanRepayment.findFirst({ where: { id: params.rid, loanId: params.id } })
    if (!repayment) return NextResponse.json({ error: "Remboursement introuvable" }, { status: 404 })
    await prisma.loanRepayment.delete({ where: { id: repayment.id } })
    const loan = await prisma.loan.findUniqueOrThrow({ where: { id: params.id }, include: loanInclude })
    await prisma.activityLog.create({
      data: {
        userId: session.user.id,
        action: "DELETE",
        entityType: "Loan",
        entityId: loan.id,
        description: `Remboursement annulé : ${formatFCFA(repayment.amount)} à ${loan.lenderName}`,
      },
    })
    return NextResponse.json(serializeLoan(loan))
  } catch (error) {
    console.error("[api/prets/:id/remboursements/:rid DELETE]", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
