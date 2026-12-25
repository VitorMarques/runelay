const PART = /\$'((?:\\[\s\S]|[^'\\])*)'|"((?:\\[\s\S]|[^"\\])*)"|'([^']*)'|([^\s"'])/g;
const TOKEN = new RegExp(`(?:${PART.source})+`, "g");

const CONTROL_ESCAPES: Record<string, string> = { "\\n": "\n", "\\r": "\r", "\\t": "\t", "\\\\": "\\", "\\'": "'" };

const formatArgument = (argument: string) => {
  if (/[\r\n]/.test(argument)) {
    const escaped = argument.replace(/[\\']/g, "\\$&").replaceAll("\n", "\\n").replaceAll("\r", "\\r");
    return `$'${escaped}'`;
  }
  if (argument && !/[\s"']/.test(argument)) return argument;
  return `"${argument.replace(/[\\"]/g, "\\$&")}"`;
};

const parseToken = (token: string) =>
  token.replace(PART, (_, control?: string, double?: string, single?: string, plain?: string) => {
    if (control !== undefined) return control.replace(/\\[\s\S]/g, (pair) => CONTROL_ESCAPES[pair] ?? pair);
    if (double !== undefined) return double.replace(/\\([\\"])/g, "$1");
    return single ?? plain ?? "";
  });

export const formatCommandLine = (parts: string[]) => parts.map(formatArgument).join(" ");

export const parseCommandLine = (text: string): string[] | null => {
  if (text.replace(TOKEN, "").trim()) return null;
  return (text.match(TOKEN) ?? []).map(parseToken);
};
