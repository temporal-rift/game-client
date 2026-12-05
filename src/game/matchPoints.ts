import type { MatchPoints } from '../api/projection'

export function compareMatchPoints(left: MatchPoints, right: MatchPoints): number {
  const difference = BigInt(left.numerator) * BigInt(right.denominator)
    - BigInt(right.numerator) * BigInt(left.denominator)
  return difference < 0n ? -1 : Number(difference > 0n)
}

export function formatMatchPoints({ numerator, denominator }: MatchPoints): string {
  const top = BigInt(numerator)
  const bottom = BigInt(denominator)
  const whole = top / bottom
  const remainder = top % bottom
  if (remainder === 0n) return String(whole)
  const fraction = remainder === 1n && denominator === 2 ? '½' : `${remainder}/${denominator}`
  return whole === 0n ? fraction : `${whole} ${fraction}`
}
