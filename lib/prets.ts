import { z } from "zod"

// Prêts et avances (D-239) : règles partagées serveur et client. Un prêt reçu
// et son remboursement sont des dettes : ils n'entrent jamais dans les
// recettes, les dépenses, le bénéfice ni la marge (lib/comptabilite.ts ne les
// lit pas).

export const LENDER_TYPES = {
  associe: "Associé",
  tiers: "Tiers",
} as const
export type LenderType = keyof typeof LENDER_TYPES
export const LENDER_TYPE_KEYS = Object.keys(LENDER_TYPES) as [LenderType, ...LenderType[]]

export const LOAN_METHODS = {
  wave: "Wave",
  especes: "Espèces",
  virement: "Virement",
  autre: "Autre",
} as const
export type LoanMethod = keyof typeof LOAN_METHODS
export const LOAN_METHOD_KEYS = Object.keys(LOAN_METHODS) as [LoanMethod, ...LoanMethod[]]

export const LOAN_STATUSES = {
  en_cours: "En cours",
  rembourse: "Remboursé",
} as const
export type LoanStatus = keyof typeof LOAN_STATUSES

export const LOAN_REASON_MAX = 200
export const LOAN_NOTES_MAX = 1000
export const LENDER_NAME_MAX = 120
export const REPAYMENT_NOTE_MAX = 300

// Montant en FCFA, entier et strictement positif
const amountSchema = z
  .number({ message: "Montant requis" })
  .int("Montant en FCFA, sans décimales")
  .positive("Le montant doit être supérieur à 0")
  .max(1_000_000_000, "Montant trop élevé")

const dateSchema = z
  .string({ message: "Date requise" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide")
  .refine((v) => !Number.isNaN(new Date(`${v}T12:00:00`).getTime()), "Date invalide")

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max} caractères maximum`)
    .nullish()
    .transform((v) => (v ? v : null))

export const loanInputSchema = z
  .object({
    lenderType: z.enum(LENDER_TYPE_KEYS, { message: "Type de prêteur requis" }),
    lenderUserId: z.string().trim().nullish().transform((v) => (v ? v : null)),
    lenderName: z.string().trim().max(LENDER_NAME_MAX, `${LENDER_NAME_MAX} caractères maximum`).nullish(),
    amount: amountSchema,
    date: dateSchema,
    reason: z
      .string({ message: "Motif requis" })
      .trim()
      .min(1, "Motif requis")
      .max(LOAN_REASON_MAX, `${LOAN_REASON_MAX} caractères maximum`),
    method: z.enum(LOAN_METHOD_KEYS, { message: "Moyen requis" }),
    notes: optionalText(LOAN_NOTES_MAX),
  })
  .superRefine((data, ctx) => {
    if (data.lenderType === "associe" && !data.lenderUserId) {
      ctx.addIssue({ code: "custom", path: ["lenderUserId"], message: "Choisissez l'associé" })
    }
    if (data.lenderType === "tiers" && !data.lenderName?.trim()) {
      ctx.addIssue({ code: "custom", path: ["lenderName"], message: "Nom du prêteur requis" })
    }
  })
export type LoanInput = z.output<typeof loanInputSchema>

export const repaymentInputSchema = z.object({
  amount: amountSchema,
  date: dateSchema,
  method: z.enum(LOAN_METHOD_KEYS, { message: "Moyen requis" }),
  note: optionalText(REPAYMENT_NOTE_MAX),
})
export type RepaymentInput = z.output<typeof repaymentInputSchema>

// Date saisie (AAAA-MM-JJ) stockée à midi pour éviter tout glissement de jour
export function dateFromInput(value: string): Date {
  return new Date(`${value}T12:00:00`)
}

export function dateToInput(value: Date | string): string {
  const d = new Date(value)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function sumAmounts(items: Array<{ amount: number }>): number {
  return items.reduce((s, i) => s + i.amount, 0)
}

// Reste dû, jamais négatif ; statut calculé
export function loanTotals(loan: { amount: number; repayments: Array<{ amount: number }> }) {
  const repaid = sumAmounts(loan.repayments)
  const remaining = Math.max(0, Math.round(loan.amount - repaid))
  const status: LoanStatus = remaining > 0 ? "en_cours" : "rembourse"
  return { repaid, remaining, status }
}

export function repaymentExceedsMessage(remaining: number): string {
  return remaining > 0
    ? `Le remboursement dépasse le reste dû (${formatAmount(remaining)}).`
    : "Ce prêt est déjà entièrement remboursé."
}

export function amountBelowRepaidMessage(repaid: number): string {
  return `Le montant ne peut pas être inférieur au total déjà remboursé (${formatAmount(repaid)}).`
}

// Même format que la comptabilité (formatFCFA), sans dépendre du module
function formatAmount(amount: number): string {
  return new Intl.NumberFormat("fr-FR").format(Math.round(amount)) + " FCFA"
}

// Clé de prêteur pour les filtres et le détail par prêteur
export function lenderKey(loan: { lenderType: string; lenderUserId: string | null; lenderName: string }): string {
  return loan.lenderType === "associe" && loan.lenderUserId ? `u:${loan.lenderUserId}` : `t:${loan.lenderName.trim().toLowerCase()}`
}

// Total des restes dus et détail par prêteur (plus grosse dette en premier)
export function debtsByLender(
  loans: Array<{ lenderType: string; lenderUserId: string | null; lenderName: string; amount: number; repayments: Array<{ amount: number }> }>
) {
  const map = new Map<string, { key: string; name: string; remaining: number }>()
  let total = 0
  for (const loan of loans) {
    const { remaining } = loanTotals(loan)
    if (remaining <= 0) continue
    total += remaining
    const key = lenderKey(loan)
    const entry = map.get(key) ?? { key, name: loan.lenderName, remaining: 0 }
    entry.remaining += remaining
    map.set(key, entry)
  }
  return { total, byLender: Array.from(map.values()).sort((a, b) => b.remaining - a.remaining) }
}
