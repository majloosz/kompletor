export interface ProfilPaczki {
  id: string
  nazwa: string
  lengthCm: number
  widthCm: number
  heightCm: number
  weightG: number
}

const ID = /^[a-z0-9_]{1,32}$/

export function odczytajProfile(value: unknown): ProfilPaczki[] {
  if (!Array.isArray(value)) return []
  const profile: ProfilPaczki[] = []
  const ids = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return []
    const p = entry as Record<string, unknown>
    if (typeof p.id !== 'string' || !ID.test(p.id) || ids.has(p.id) || typeof p.nazwa !== 'string' || !p.nazwa.trim() || p.nazwa.length > 60) return []
    const values = [p.lengthCm, p.widthCm, p.heightCm, p.weightG]
    if (values.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 100_000)) return []
    ids.add(p.id)
    profile.push({ id: p.id, nazwa: p.nazwa.trim(), lengthCm: p.lengthCm as number, widthCm: p.widthCm as number, heightCm: p.heightCm as number, weightG: p.weightG as number })
  }
  return profile
}

export function miesciSieWLimicie(p: ProfilPaczki, limit: { length: number; width: number; height: number }): boolean {
  const boki = [p.lengthCm, p.widthCm, p.heightCm].sort((a, b) => b - a)
  const limity = [limit.length, limit.width, limit.height].sort((a, b) => b - a)
  return limity.every((v, i) => Number.isFinite(v) && v > 0 && boki[i]! <= v)
}
