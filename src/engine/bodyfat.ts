/** US Navy body fat % (men). All measurements in cm. */
export function navyBodyFat(waistCm: number, neckCm: number, heightCm: number): number {
  if (waistCm <= neckCm) throw new Error('Waist must be larger than neck')
  return 495 / (1.0324 - 0.19077 * Math.log10(waistCm - neckCm) + 0.15456 * Math.log10(heightCm)) - 450
}
