import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { renderToBuffer } from "@react-pdf/renderer"

import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import {
  EXPENSE_CATEGORIES_LABELS,
  loadRecettes,
  recettesByProject,
  sumRecettes,
} from "@/lib/comptabilite"
import { PARAM_DEFAULTS } from "@/lib/parametres"
import { debtsByLender, loanTotals } from "@/lib/prets"
import {
  PdfRapportComptable,
  type CategorieTotal,
  type DepenseItem,
  type PretItem,
  type RecetteItem,
  type RentabiliteItem,
} from "@/components/admin/comptabilite/pdf-rapport-comptable"

export const runtime = "nodejs"

const MONTH_LABELS_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
]

function periodeRange(year: number, month: number | null) {
  if (month !== null) {
    const start = new Date(year, month - 1, 1)
    const end = new Date(year, month, 1)
    const label = `${MONTH_LABELS_FR[month - 1]} ${year}`
    return { start, end, label, fileLabel: `${year}-${String(month).padStart(2, "0")}` }
  }
  const start = new Date(year, 0, 1)
  const end = new Date(year + 1, 0, 1)
  return { start, end, label: `Année ${year}`, fileLabel: String(year) }
}

function formatDateFr(d: Date | null) {
  if (!d) return ""
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d)
}

async function loadCompany() {
  try {
    const rows = await prisma.setting.findMany({
      where: { key: { in: ["company_name", "company_address"] } },
    })
    const map = new Map(rows.map((r) => [r.key, r.value]))
    return {
      companyName:
        map.get("company_name") || PARAM_DEFAULTS.company_name || "Jolof Stream",
      companyAddress:
        map.get("company_address") ||
        PARAM_DEFAULTS.company_address ||
        "Dakar, Sénégal",
    }
  } catch {
    return {
      companyName: PARAM_DEFAULTS.company_name || "Jolof Stream",
      companyAddress: PARAM_DEFAULTS.company_address || "Dakar, Sénégal",
    }
  }
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(req.url)
    const now = new Date()
    const year = Number(searchParams.get("year") ?? now.getFullYear())
    const monthParam = searchParams.get("month")
    const month = monthParam ? Number(monthParam) : null
    const { start, end, label, fileLabel } = periodeRange(year, month)

    const [recettesEntries, expenses, projects, company, loans] =
      await Promise.all([
        // Definition unique des recettes (factures, avoirs, formations)
        loadRecettes(prisma, { gte: start, lt: end }),
        prisma.expense.findMany({
          where: { date: { gte: start, lt: end } },
          orderBy: { date: "asc" },
        }),
        prisma.project.findMany({
          include: {
            client: { select: { name: true } },
            expenses: {
              where: { date: { gte: start, lt: end } },
              select: { amount: true },
            },
          },
        }),
        loadCompany(),
        // Prêts et avances : situation à la date du rapport (hors résultat)
        prisma.loan.findMany({
          include: { repayments: { select: { amount: true } } },
          orderBy: { date: "asc" },
        }),
      ])

    const totalRecettes = sumRecettes(recettesEntries)
    const recettesProjet = recettesByProject(recettesEntries)
    const totalDepenses = expenses.reduce((s, e) => s + e.amount, 0)
    const benefice = totalRecettes - totalDepenses
    const marge = totalRecettes > 0 ? (benefice / totalRecettes) * 100 : 0

    // Ordre chronologique ; un avoir apparait en negatif a sa date d'emission
    const recettes: RecetteItem[] = recettesEntries.map((e) => ({
      date: formatDateFr(e.date),
      reference: e.reference,
      client:
        e.source === "formation"
          ? `${e.clientName} (Formation${e.partialPayment ? " - acompte" : ""} : ${e.projectTitle ?? ""})`
          : e.source === "avoir"
            ? `${e.clientName} (Avoir)`
            : e.clientName,
      totalTtc: e.totalTtc,
    }))

    const depensesItems: DepenseItem[] = expenses.map((e) => ({
      date: formatDateFr(e.date),
      description: e.description,
      categorie: EXPENSE_CATEGORIES_LABELS[e.category] ?? e.category,
      montant: e.amount,
    }))

    // Categories aggregees
    const catMap = new Map<string, number>()
    for (const e of expenses) {
      catMap.set(e.category, (catMap.get(e.category) ?? 0) + e.amount)
    }
    const categories: CategorieTotal[] = Array.from(catMap.entries())
      .map(([k, v]) => ({
        categorie: EXPENSE_CATEGORIES_LABELS[k] ?? k,
        montant: v,
        pourcentage: totalDepenses > 0 ? (v / totalDepenses) * 100 : 0,
      }))
      .sort((a, b) => b.montant - a.montant)

    const rentabilite: RentabiliteItem[] = projects
      .map((p) => {
        const r = recettesProjet.get(p.id) ?? 0
        const d = p.expenses.reduce((s, e) => s + e.amount, 0)
        const b = r - d
        const m = r > 0 ? (b / r) * 100 : 0
        return {
          title: p.title,
          client: p.client.name,
          recettes: r,
          depenses: d,
          benefice: b,
          marge: m,
        }
      })
      .filter((p) => p.recettes !== 0 || p.depenses > 0)
      .sort((a, b) => b.benefice - a.benefice)

    const prets: PretItem[] = loans.map((loan) => {
      const t = loanTotals(loan)
      return {
        date: formatDateFr(loan.date),
        preteur: loan.lenderName,
        motif: loan.reason,
        montant: loan.amount,
        rembourse: t.repaid,
        resteDu: t.remaining,
      }
    })
    const dettes = debtsByLender(loans)

    const generatedAt = new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(now)

    const pdfElement = PdfRapportComptable({
      periode: label,
      resume: {
        totalRecettes,
        totalDepenses,
        benefice,
        marge,
        countRecettes: recettesEntries.length,
        countDepenses: expenses.length,
      },
      recettes,
      depenses: depensesItems,
      rentabilite,
      categories,
      prets,
      totalDettes: dettes.total,
      dettesParPreteur: dettes.byLender.map((d) => ({ preteur: d.name, resteDu: d.remaining })),
      dateSituation: formatDateFr(now),
      companyName: company.companyName,
      companyAddress: company.companyAddress,
      generatedAt,
    })

    const buffer = await renderToBuffer(pdfElement)
    const filename = `jolofstream-rapport-${fileLabel}.pdf`
    const body = new Uint8Array(buffer)

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    console.error("[api/comptabilite/export/pdf]", error)
    return NextResponse.json(
      { error: "Erreur génération PDF" },
      { status: 500 }
    )
  }
}
