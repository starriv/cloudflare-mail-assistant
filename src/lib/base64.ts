export function toBase64(bytes: Uint8Array): string {
  if ("toBase64" in bytes && typeof bytes.toBase64 === "function") return bytes.toBase64();

  // Node.js 24 尚无 Uint8Array.toBase64，按 3 的倍数分块以免中途补位。
  const chunk = 3 * 4096;
  let result = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    result += btoa(String.fromCharCode(...bytes.subarray(i, i + chunk)));
  }
  return result;
}
