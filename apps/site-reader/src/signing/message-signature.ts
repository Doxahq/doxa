/** A component of the signature base (RFC 9421, 2): its identifier as sent, and its value. */
export interface SignedComponent {
  /** For example `"@authority"`, `"signature-agent"` or `"@authority";req`. */
  id: string;
  value: string;
}

export type SignatureParam = readonly [name: string, value: string | number];

/** The inner list and parameters of `Signature-Input` and `@signature-params` (RFC 9421, 2.3). */
export function signatureParams(components: readonly SignedComponent[], params: readonly SignatureParam[]): string {
  const list = `(${components.map((component) => component.id).join(" ")})`;
  return list + params.map(([name, value]) => `;${name}=${typeof value === "number" ? value : `"${value}"`}`).join("");
}

/** The text that the key signs (RFC 9421, 2.5). It has no newline at the end. */
export function signatureBase(components: readonly SignedComponent[], params: string): string {
  return [...components.map((component) => `${component.id}: ${component.value}`), `"@signature-params": ${params}`].join("\n");
}
