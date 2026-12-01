import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { formatFCFA } from "@/lib/comptabilite"
import { dateFromInput, debtsByLender, lenderKey, loanInputSchema } from "@/lib/prets"
import { loanInclude, resolveLenderName, serializeLoan, zodIssues } from "@/lib/prets-server"

export const dynamic = "force-dynamic"

// Liste des prêts (filtres statut, prêteur, période) et dettes totales,
// calculées sur tous les prêts quels que soient les filtres
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })

  try {
    const { searchParams } = new URL(req.url)
    const status = searchParams.get("status") ?? ""
    const lender = searchParams.get("lender") ?? ""
    const from = searchParams.get("from") ?? ""
    const to = searchParams.get("to") ?? ""

    const loans = await prisma.loan.findMany({ include: loanInclude, orderBy: [{ date: "desc" }, { createdAt: "desc" }] })
    const all = loans.map(serializeLoan)
    const debts = debtsByLender(loans)

    const lenders = new Map<string, string>()
    for (const loan of loans) lenders.set(lenderKey(loan), loan.lenderName)

    const fromTime = /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(`${from}T00:00:00`).getTime() : null
    const toTime = /^\d{4}-\d{2}-\d{2}$/.test(to) ? new Date(`${to}T23:59:59.999`).getTime() : null
    const filtered = all.filter((loan, i) => {
      if (status && loan.status !== status) return false
      if (lender && lenderKey(loans[i]) !== lender) return false
      const t = new Date(loan.date).getTime()
      if (fromTime !== null && t < fromTime) return false
      if (toTime !== null && t > toTime) return false
      return true
    })

    return NextResponse.json({
      loans: filtered,
      debts,
      lenders: Array.from(lenders.entries())
        .map(([key, name]) => ({ key, name }))
        .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    })
  } catch (error) {
    console.error("[api/prets GET]", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 })

  const parsed = loanInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides", fields: zodIssues(parsed.error) }, { status: 400 })
  }
  try {
    const data = parsed.data
    const lender = await resolveLenderName(data)
    if (!lender.ok) return NextResponse.json({ error: lender.error, fields: { lenderUserId: lender.error } }, { status: 400 })

    const loan = await prisma.loan.create({
      data: {
        lenderType: data.lenderType,
        lenderUserId: lender.userId,
        lenderName: lender.name,
        amount: data.amount,
        date: dateFromInput(data.date),
        reason: data.reason,
        method: data.method,
        notes: data.notes,
        createdBy: session.user.id,
      },
      include: loanInclude,
    })
    await prisma.activityLog.create({
      data: {
        userId: session.user.id,
        action: "CREATE",
        entityType: "Loan",
        entityId: loan.id,
        description: `Prêt enregistré : ${loan.lenderName}, ${formatFCFA(loan.amount)} (${loan.reason})`,
      },
    })
    return NextResponse.json(serializeLoan(loan), { status: 201 })
  } catch (error) {
    console.error("[api/prets POST]", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
