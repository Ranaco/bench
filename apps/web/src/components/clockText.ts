/** The circuit's time as the time bar shows it: seconds to a tenth, minutes once there are any (1:02.4). */
export function clockText(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return minutes > 0 ? `${String(minutes)}:${rest.toFixed(1).padStart(4, '0')}` : `${rest.toFixed(1)} s`;
}
