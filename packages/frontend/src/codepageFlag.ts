import { resolveCodePage, CODE_PAGES, CODE_PAGE_MENU, DEFAULT_CODE_PAGE, type CodePage } from '@tn3270/core';

/**
 * `-codepage NAME` / `-charset NAME` (x3270.c:156, :159), shared by every front end. The error
 * factory is injected because each front end has its own `UsageError`, as `takeTlsFlag` does.
 * The message puts the remedy first, so a truncated line still says what to type. With 32 pages
 * the remedy is `-codepage help`, not the list itself.
 */
export function codePageFlag(
  flag: string, value: string | undefined, usageError: (m: string) => Error,
): CodePage {
  if (value === undefined) throw usageError(`${flag} needs a value; -codepage help lists them`);
  try {
    return resolveCodePage(value);
  } catch (e) {
    throw usageError(`${flag}: ${(e as Error).message}`);
  }
}

/** `-codepage help`'s output: each canonical page with x3270's menu labels, the default first. */
export function codePageListing(): string {
  return [...CODE_PAGES.keys()].map((name) => {
    const labels = CODE_PAGE_MENU.filter((m) => m.name === name).map((m) => m.label);
    const shown = labels.length > 0 ? labels.join('; ') : '(no menu entry)';
    return `${name}  ${shown}${name === DEFAULT_CODE_PAGE.name ? ' (default)' : ''}`;
  }).join('\n');
}
