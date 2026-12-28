import { codeFence } from "./stringify";
import { mapProse } from "./scan";

export interface PreparedSource {
  source: string;
  hasMath: boolean;
}

/**
 * Changes the parts of the source that no Markdown parser reads: formulas,
 * custom heading ids, and links with spaces in the address.
 */
export function prepareSource(source: string, options: { inlineDollarMath: boolean }): PreparedSource {
  let hasMath = false;
  const mathCode = (formula: string) => {
    hasMath = true;
    const text = formula.replace(/\s+/g, " ").trim();
    return text.includes("`") ? text : `\`${text}\``;
  };
  const prepared = mapProse(source, (prose) => {
    let text = prose
      .replace(/^([ \t]*#{1,6}[ \t][^\n]*?)[ \t]*\\?\{#[\w:.-]{1,200}\\?\}[ \t]*$/gm, "$1")
      .replace(/(\]\()([^()<>"'\n]*[^()<>"'\s][ \t][^()<>"'\n]*)\)/g, (match, open: string, url: string) => (/^\s*\S+\s*$/.test(url) ? match : `${open}<${url.trim()}>)`));
    if (text.includes("$$")) {
      text = text
        .replace(/^([ \t]*)\$\$[ \t]*(\n?[^$]{1,5000}?)\$\$[ \t]*$/gm, (_match, indent: string, formula: string) => {
          hasMath = true;
          const lines = codeFence(formula.trim(), "latex").split("\n").map((line) => indent + line.trimStart());
          return `\n${lines.join("\n")}\n`;
        })
        .replace(/\$\$([^$\n]{1,1000})\$\$/g, (_match, formula: string) => mathCode(formula));
    }
    if (options.inlineDollarMath && text.includes("$")) {
      // `$5 and $6` is money: a formula has a command, a power or an index.
      text = text.replace(/(^|[^\\$\w])\$(?![\s$])([^$\n]{1,500}?)(?<![\s\\])\$(?![\w$])/g, (match, before: string, formula: string) =>
        /\\[A-Za-z]|\^|_\{|_[A-Za-z0-9]\b/.test(formula) && !/\$\{|<\/?[a-z]/i.test(formula) ? before + mathCode(formula) : match,
      );
    }
    return text;
  });
  return { source: prepared, hasMath };
}
