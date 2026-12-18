/**
 * How much of the sound sits in very high frequencies: the energy of sample-to-sample changes over the
 * energy of the signal. White noise scores about 2; Kokoro's speech at 24 kHz stays far lower.
 */
export function roughness(samples) {
  let change = 0;
  let energy = 0;
  for (let i = 1; i < samples.length; i++) {
    change += (samples[i] - samples[i - 1]) ** 2;
    energy += samples[i] ** 2;
  }
  return change / energy; // NaN when the samples are NaN or all zero
}
