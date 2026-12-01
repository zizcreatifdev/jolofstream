import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import * as XLSX from "xlsx"

import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import {
  EXPENSE_CATEGORIES_LABELS,
  loadRecettes,
  recettesByProject,
  sumRecettes,
} from "@/lib/comptabilite"
import {
  LENDER_TYPES,
  LOAN_METHODS,
  LOAN_STATUSES,
  loanTotals,
} from "@/lib/prets"

export const runtime = "nodejs"

const STATUS_LABELS: Record<string, string> = {
  prospect: "Prospect",
  confirme: "Confirmé",
  en_cours: "En cours",
  livre: "Livre",
  archive: "Archivé",
  perdu: "Perdu",
  termine: "Terminé",
  annule: "Annulé",
  pause: "Pause",
}

function periodeRange(year: number, month: number | null) {
  if (month !== null) {
    const start = new Date(year, month - 1, 1)
    const end = new Date(year, month, 1)
    return { start, end, label: `${String(month).padStart(2, "0")}-${year}` }
  }
  const start = new Date(year, 0, 1)
  const end = new Date(year + 1, 0, 1)
  return { start, end, label: String(year) }
}

function applyHeaderStyle(
  ws: XLSX.WorkSheet,
  cols: number,
  rowIndex: number = 0
) {
  for (let c = 0; c < cols; c++) {
    const cell = XLSX.utils.encode_cell({ r: rowIndex, c })
    if (!ws[cell]) continue
    ws[cell].s = {
      font: { bold: true, color: { rgb: "FFFFFF" } },
      fill: { fgColor: { rgb: "C8151B" } },
      alignment: { horizontal: "center", vertical: "center" },
    }
  }
}

function setNumberFormat(
  ws: XLSX.WorkSheet,
  startRow: number,
  endRow: number,
  columns: number[]
) {
  for (let r = startRow; r <= endRow; r++) {
    for (const c of columns) {
      const cell = XLSX.utils.encode_cell({ r, c })
      if (ws[cell]) {
        ws[cell].t = "n"
        ws[cell].z = "#,##0"
      }
    }
  }
}

function autoSizeColumns(rows: (string | number)[][], headerLen: number[]) {
  const widths = [...headerLen]
  for (const row of rows) {
    row.forEach((val, i) => {
      const len = String(val ?? "").length
      if (len > (widths[i] ?? 0)) widths[i] = len
    })
  }
  return widths.map((w) => ({ wch: Math.min(60, Math.max(10, w + 2)) }))
}

function formatDateFr(d: Date | null) {
  if (!d) return ""
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d)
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
    const { start, end, label } = periodeRange(year, month)

    const [recettesEntries, expenses, projects, loans] =
      await Promise.all([
        // Definition unique des recettes (factures, avoirs, formations)
        loadRecettes(prisma, { gte: start, lt: end }),
        prisma.expense.findMany({
          where: { date: { gte: start, lt: end } },
          include: { project: { select: { title: true } } },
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
        // Prêts et avances : situation à la date du rapport (hors résultat)
        prisma.loan.findMany({
          include: { repayments: { orderBy: { date: "asc" } } },
          orderBy: { date: "asc" },
        }),
      ])

    const facturesEntries = recettesEntries.filter((e) => e.source === "invoice")
    const avoirsEntries = recettesEntries.filter((e) => e.source === "avoir")
    const formationsEntries = recettesEntries.filter(
      (e) => e.source === "formation"
    )
    const totalRecettesFactures = sumRecettes(facturesEntries)
    const totalRecettesAvoirs = sumRecettes(avoirsEntries)
    const totalRecettesFormations = sumRecettes(formationsEntries)
    const totalRecettes = sumRecettes(recettesEntries)
    const recettesProjet = recettesByProject(recettesEntries)
    const totalDepenses = expenses.reduce((s, e) => s + e.amount, 0)
    const benefice = totalRecettes - totalDepenses
    const marge = totalRecettes > 0 ? (benefice / totalRecettes) * 100 : 0

    const wb = XLSX.utils.book_new()

    // Feuille 1 : Resume
    const resumeRows: (string | number)[][] = [
      ["Indicateur", "Valeur"],
      ["Période", label],
      ["Total recettes (FCFA)", Math.round(totalRecettes)],
      ["  dont factures payées (FCFA)", Math.round(totalRecettesFactures)],
      [
        "  dont avoirs sur factures payées (FCFA)",
        Math.round(totalRecettesAvoirs),
      ],
      [
        "  dont paiements formations (FCFA)",
        Math.round(totalRecettesFormations),
      ],
      ["Total dépenses (FCFA)", Math.round(totalDepenses)],
      ["Bénéfice net (FCFA)", Math.round(benefice)],
      ["Marge (%)", Number(marge.toFixed(2))],
      ["Nombre factures payées", facturesEntries.length],
      ["Nombre avoirs", avoirsEntries.length],
      ["Nombre paiements formations", formationsEntries.length],
      ["Nombre dépenses", expenses.length],
    ]
    const wsResume = XLSX.utils.aoa_to_sheet(resumeRows)
    applyHeaderStyle(wsResume, 2)
    setNumberFormat(wsResume, 2, resumeRows.length - 1, [1])
    wsResume["!cols"] = autoSizeColumns(resumeRows, [34, 22])
    XLSX.utils.book_append_sheet(wb, wsResume, "Résumé")

    // Feuille 2 : Recettes (factures payees + paiements formations)
    const recettesHeader = [
      "Date",
      "Type",
      "Référence",
      "Client",
      "Projet / Session",
      "Montant HT",
      "BRS",
      "TVA",
      "Total TTC",
    ]
    type RecetteRow = {
      sortDate: number
      date: string
      type: string
      reference: string
      client: string
      projet: string
      ht: number
      brs: number
      tva: number
      ttc: number
    }
    const recettesData: RecetteRow[] = recettesEntries.map((e) => ({
      sortDate: e.date.getTime(),
      date: formatDateFr(e.date),
      type:
        e.source === "formation"
          ? e.partialPayment
            ? "Formation (acompte)"
            : "Formation"
          : e.source === "avoir"
            ? "Avoir"
            : "Facture",
      reference: e.reference,
      client: e.clientName,
      projet: e.projectTitle ?? "",
      ht: Math.round(e.subtotalHt),
      brs: Math.round(e.brsAmount),
      tva: Math.round(e.tvaAmount),
      ttc: Math.round(e.totalTtc),
    }))

    const recettesRows: (string | number)[][] = [recettesHeader]
    for (const row of recettesData) {
      recettesRows.push([
        row.date,
        row.type,
        row.reference,
        row.client,
        row.projet,
        row.ht,
        row.brs,
        row.tva,
        row.ttc,
      ])
    }
    const wsRecettes = XLSX.utils.aoa_to_sheet(recettesRows)
    applyHeaderStyle(wsRecettes, recettesHeader.length)
    setNumberFormat(
      wsRecettes,
      1,
      recettesRows.length - 1,
      [5, 6, 7, 8]
    )
    wsRecettes["!cols"] = autoSizeColumns(
      recettesRows,
      recettesHeader.map((h) => h.length)
    )
    XLSX.utils.book_append_sheet(wb, wsRecettes, "Recettes")

    // Feuille 3 : Depenses
    const depensesHeader = [
      "Date",
      "Description",
      "Catégorie",
      "Projet",
      "Montant",
    ]
    const depensesRows: (string | number)[][] = [depensesHeader]
    for (const exp of expenses) {
      depensesRows.push([
        formatDateFr(exp.date),
        exp.description,
        EXPENSE_CATEGORIES_LABELS[exp.category] ?? exp.category,
        exp.project?.title ?? "",
        Math.round(exp.amount),
      ])
    }
    const wsDepenses = XLSX.utils.aoa_to_sheet(depensesRows)
    applyHeaderStyle(wsDepenses, depensesHeader.length)
    setNumberFormat(wsDepenses, 1, depensesRows.length - 1, [4])
    wsDepenses["!cols"] = autoSizeColumns(
      depensesRows,
      depensesHeader.map((h) => h.length)
    )
    XLSX.utils.book_append_sheet(wb, wsDepenses, "Dépenses")

    // Feuille 4 : Rentabilite par projet
    const rentaHeader = [
      "Projet",
      "Client",
      "Statut",
      "Recettes",
      "Dépenses",
      "Bénéfice",
      "Marge %",
    ]
    const rentaData = projects
      .map((p) => {
        const r = recettesProjet.get(p.id) ?? 0
        const d = p.expenses.reduce((s, e) => s + e.amount, 0)
        const b = r - d
        const m = r > 0 ? (b / r) * 100 : 0
        return {
          title: p.title,
          client: p.client.name,
          status: STATUS_LABELS[p.status] ?? p.status,
          recettes: r,
          depenses: d,
          benefice: b,
          marge: m,
        }
      })
      .filter((p) => p.recettes !== 0 || p.depenses > 0)
      .sort((a, b) => b.recettes - a.recettes)

    const rentaRows: (string | number)[][] = [rentaHeader]
    for (const p of rentaData) {
      rentaRows.push([
        p.title,
        p.client,
        p.status,
        Math.round(p.recettes),
        Math.round(p.depenses),
        Math.round(p.benefice),
        Number(p.marge.toFixed(2)),
      ])
    }
    const wsRenta = XLSX.utils.aoa_to_sheet(rentaRows)
    applyHeaderStyle(wsRenta, rentaHeader.length)
    setNumberFormat(wsRenta, 1, rentaRows.length - 1, [3, 4, 5, 6])
    wsRenta["!cols"] = autoSizeColumns(
      rentaRows,
      rentaHeader.map((h) => h.length)
    )
    XLSX.utils.book_append_sheet(wb, wsRenta, "Rentabilité")

    // Feuille 5 : Prets et avances (dettes, n'entrent pas dans le resultat)
    const pretsHeader = [
      "Date",
      "Prêteur",
      "Type",
      "Motif",
      "Moyen",
      "Montant",
      "Remboursé",
      "Reste dû",
      "Statut",
    ]
    const pretsRows: (string | number)[][] = [
      [`Situation au ${formatDateFr(now)} : prêts et remboursements, hors recettes et dépenses`],
      pretsHeader,
    ]
    let totalDettes = 0
    for (const loan of loans) {
      const t = loanTotals(loan)
      totalDettes += t.remaining
      pretsRows.push([
        formatDateFr(loan.date),
        loan.lenderName,
        LENDER_TYPES[loan.lenderType as keyof typeof LENDER_TYPES] ?? loan.lenderType,
        loan.reason,
        LOAN_METHODS[loan.method as keyof typeof LOAN_METHODS] ?? loan.method,
        Math.round(loan.amount),
        Math.round(t.repaid),
        Math.round(t.remaining),
        LOAN_STATUSES[t.status],
      ])
    }
    const pretsEnd = pretsRows.length - 1
    pretsRows.push([])
    const rembHeaderRow = pretsRows.length
    const rembHeader = ["Date", "Prêteur", "Motif du prêt", "Moyen", "Montant", "Note"]
    pretsRows.push(rembHeader)
    const rembRows = loans
      .flatMap((loan) =>
        loan.repayments.map((r) => ({ loan, r }))
      )
      .sort((a, b) => a.r.date.getTime() - b.r.date.getTime())
    for (const { loan, r } of rembRows) {
      pretsRows.push([
        formatDateFr(r.date),
        loan.lenderName,
        loan.reason,
        LOAN_METHODS[r.method as keyof typeof LOAN_METHODS] ?? r.method,
        Math.round(r.amount),
        r.note ?? "",
      ])
    }
    const rembEnd = pretsRows.length - 1
    pretsRows.push([])
    pretsRows.push(["Total des dettes (FCFA)", Math.round(totalDettes)])
    const totalRow = pretsRows.length - 1

    const wsPrets = XLSX.utils.aoa_to_sheet(pretsRows)
    applyHeaderStyle(wsPrets, pretsHeader.length, 1)
    applyHeaderStyle(wsPrets, rembHeader.length, rembHeaderRow)
    setNumberFormat(wsPrets, 2, pretsEnd, [5, 6, 7])
    setNumberFormat(wsPrets, rembHeaderRow + 1, rembEnd, [4])
    setNumberFormat(wsPrets, totalRow, totalRow, [1])
    wsPrets["!cols"] = autoSizeColumns(
      pretsRows.slice(1),
      pretsHeader.map((h) => h.length)
    )
    XLSX.utils.book_append_sheet(wb, wsPrets, "Prêts et avances")

    const buffer = XLSX.write(wb, {
      type: "buffer",
      bookType: "xlsx",
      cellStyles: true,
    }) as Buffer

    const filename = `jolofstream-comptabilite-${label}.xlsx`
    const body = new Uint8Array(buffer)

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    console.error("[api/comptabilite/export/excel]", error)
    return NextResponse.json(
      { error: "Erreur génération Excel" },
      { status: 500 }
    )
  }
}
