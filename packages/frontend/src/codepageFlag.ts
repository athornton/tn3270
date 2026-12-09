import { resolveCodePage, parseCgcsgid, CODE_PAGES, CODE_PAGE_MENU, DEFAULT_CODE_PAGE, type CodePage } from '@tn3270/core';

/**
 * `-codepage NAME` / `-charset NAME` (x3270.c:156, :159), shared by every front end. The error
 * factory is injected because each front end has its own `UsageError`, as `takeTlsFlag` does.
 * The message puts the remedy first, so a truncated line still says what to type. With 32 pages
 * the remedy is `-codepage help`, not the list itself. `answerInfoFlag` answers `-codepage help`
 * only when it is the whole argv; alongside anything else, the value `help` reaches here and is
 * refused with a usage error that says why, rather than being looked up as an unknown page name.
 */
export function codePageFlag(
  flag: string, value: string | undefined, usageError: (m: string) => Error,
): CodePage {
  if (value === undefined) throw usageError(`${flag} needs a value; -codepage help lists them`);
  if (value.toLowerCase() === 'help') {
    throw usageError(`${flag} help lists the code pages when given alone: run it with no other arguments`);
  }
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

/** `-sbcscgcsgid N`: x3270's sbcsCgcsgid resource (codepage.c:152-154), parsed as set_cgcsgid does. */
export function sbcsCgcsgidFlag(
  flag: string, value: string | undefined, usageError: (m: string) => Error,
): number {
  if (value === undefined) throw usageError(`${flag} needs a number, e.g. ${flag} 1140 or 0x02b70474`);
  const n = parseCgcsgid(value);
  if (n === undefined) {
    throw usageError(`${flag} takes a nonzero number up to 0xffffffff, e.g. 1140 or 0x02b70474 (got '${value}')`);
  }
  return n;
}

/**
 * The page a session gets: the chosen one (or the default) with the override's CGCSGID. Undefined
 * when neither was given, so callers keep passing "absent" as they do today.
 */
export function withSbcsCgcsgid(page: CodePage | undefined, override: number | undefined): CodePage | undefined {
  if (override === undefined) return page;
  return (page ?? DEFAULT_CODE_PAGE).withCgcsgid(override);
}
