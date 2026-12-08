/**
 * Every single-byte x3270 code page, with x3270's metadata, its aliases and its Options ->
 * Code Page menu.
 *
 * GENERATED FILE - do not edit by hand. Regenerate with: node packages/core/tools/gen-codepages.mjs
 * Sources: tools/x3270/unicode.c (uni[], cpaliases[]) and tools/x3270/fb-x3270 (charsetList).
 */
import { BRACKET_TO_UNICODE } from './bracket.js';
import { CP037_TO_UNICODE } from './cp037.js';
import { CP273_TO_UNICODE } from './cp273.js';
import { CP275_TO_UNICODE } from './cp275.js';
import { CP277_TO_UNICODE } from './cp277.js';
import { CP278_TO_UNICODE } from './cp278.js';
import { CP280_TO_UNICODE } from './cp280.js';
import { CP284_TO_UNICODE } from './cp284.js';
import { CP285_TO_UNICODE } from './cp285.js';
import { CP297_TO_UNICODE } from './cp297.js';
import { CP424_TO_UNICODE } from './cp424.js';
import { CP500_TO_UNICODE } from './cp500.js';
import { CP803_TO_UNICODE } from './cp803.js';
import { CP870_TO_UNICODE } from './cp870.js';
import { CP871_TO_UNICODE } from './cp871.js';
import { CP875_TO_UNICODE } from './cp875.js';
import { CP880_TO_UNICODE } from './cp880.js';
import { CP1026_TO_UNICODE } from './cp1026.js';
import { CP1047_TO_UNICODE } from './cp1047.js';
import { CP1123_TO_UNICODE } from './cp1123.js';
import { CP1140_TO_UNICODE } from './cp1140.js';
import { CP1141_TO_UNICODE } from './cp1141.js';
import { CP1142_TO_UNICODE } from './cp1142.js';
import { CP1143_TO_UNICODE } from './cp1143.js';
import { CP1144_TO_UNICODE } from './cp1144.js';
import { CP1145_TO_UNICODE } from './cp1145.js';
import { CP1146_TO_UNICODE } from './cp1146.js';
import { CP1147_TO_UNICODE } from './cp1147.js';
import { CP1148_TO_UNICODE } from './cp1148.js';
import { CP1149_TO_UNICODE } from './cp1149.js';
import { CP1158_TO_UNICODE } from './cp1158.js';
import { CP1160_TO_UNICODE } from './cp1160.js';

export interface PageData {
  readonly name: string;
  readonly table: readonly number[];
  /** x3270's host code page number (uni_t.host_codepage): About shows it. */
  readonly hostCodePage: string;
  /** x3270's CGCSGID, unparsed: `37` or `0x02b70474` (`parseCgcsgid` in codepage.ts). */
  readonly cgcsgid: string;
  /** NEW-ENVIRON KBDTYPE (uni_t.kybdtype). */
  readonly kybdtype: string;
}

/** bracket (the default) first, then x3270's table order. */
export const PAGES: readonly PageData[] = [
  { name: 'bracket', table: BRACKET_TO_UNICODE, hostCodePage: '37', cgcsgid: '37', kybdtype: 'USB' },
  { name: 'cp037', table: CP037_TO_UNICODE, hostCodePage: '37', cgcsgid: '37', kybdtype: 'USB' },
  { name: 'cp273', table: CP273_TO_UNICODE, hostCodePage: '273', cgcsgid: '273', kybdtype: 'AGB' },
  { name: 'cp275', table: CP275_TO_UNICODE, hostCodePage: '275', cgcsgid: '275', kybdtype: 'BRB' },
  { name: 'cp277', table: CP277_TO_UNICODE, hostCodePage: '277', cgcsgid: '277', kybdtype: 'NWB' },
  { name: 'cp278', table: CP278_TO_UNICODE, hostCodePage: '278', cgcsgid: '278', kybdtype: 'SWB' },
  { name: 'cp280', table: CP280_TO_UNICODE, hostCodePage: '280', cgcsgid: '280', kybdtype: 'ITB' },
  { name: 'cp284', table: CP284_TO_UNICODE, hostCodePage: '284', cgcsgid: '284', kybdtype: 'SPB' },
  { name: 'cp285', table: CP285_TO_UNICODE, hostCodePage: '285', cgcsgid: '285', kybdtype: 'UKB' },
  { name: 'cp297', table: CP297_TO_UNICODE, hostCodePage: '297', cgcsgid: '297', kybdtype: 'FAB' },
  { name: 'cp424', table: CP424_TO_UNICODE, hostCodePage: '424', cgcsgid: '0x054501a8', kybdtype: 'NCB' },
  { name: 'cp500', table: CP500_TO_UNICODE, hostCodePage: '500', cgcsgid: '500', kybdtype: 'BLI' },
  { name: 'cp803', table: CP803_TO_UNICODE, hostCodePage: '803', cgcsgid: '0x047b0323', kybdtype: 'BLI' },
  { name: 'cp870', table: CP870_TO_UNICODE, hostCodePage: '870', cgcsgid: '0x03bf0366', kybdtype: 'PLB' },
  { name: 'cp871', table: CP871_TO_UNICODE, hostCodePage: '871', cgcsgid: '871', kybdtype: 'ICB' },
  { name: 'cp875', table: CP875_TO_UNICODE, hostCodePage: '875', cgcsgid: '0x039d036b', kybdtype: 'GKB' },
  { name: 'cp880', table: CP880_TO_UNICODE, hostCodePage: '880', cgcsgid: '0x03bf0370', kybdtype: 'RUB' },
  { name: 'cp1026', table: CP1026_TO_UNICODE, hostCodePage: '1026', cgcsgid: '0x04800402', kybdtype: 'TKB' },
  { name: 'cp1047', table: CP1047_TO_UNICODE, hostCodePage: '1047', cgcsgid: '1047', kybdtype: 'USB' },
  { name: 'cp1123', table: CP1123_TO_UNICODE, hostCodePage: '1123', cgcsgid: '1123', kybdtype: 'UAB' },
  { name: 'cp1140', table: CP1140_TO_UNICODE, hostCodePage: '1140', cgcsgid: '0x02b70474', kybdtype: 'USB' },
  { name: 'cp1141', table: CP1141_TO_UNICODE, hostCodePage: '1141', cgcsgid: '0x02b70475', kybdtype: 'AGB' },
  { name: 'cp1142', table: CP1142_TO_UNICODE, hostCodePage: '1142', cgcsgid: '0x02b70476', kybdtype: 'NWB' },
  { name: 'cp1143', table: CP1143_TO_UNICODE, hostCodePage: '1143', cgcsgid: '0x02b70477', kybdtype: 'SWB' },
  { name: 'cp1144', table: CP1144_TO_UNICODE, hostCodePage: '1144', cgcsgid: '0x02b70478', kybdtype: 'ITB' },
  { name: 'cp1145', table: CP1145_TO_UNICODE, hostCodePage: '1145', cgcsgid: '0x02b70479', kybdtype: 'SPB' },
  { name: 'cp1146', table: CP1146_TO_UNICODE, hostCodePage: '1146', cgcsgid: '0x02b7047a', kybdtype: 'UKB' },
  { name: 'cp1147', table: CP1147_TO_UNICODE, hostCodePage: '1147', cgcsgid: '0x02b7047b', kybdtype: 'FAB' },
  { name: 'cp1148', table: CP1148_TO_UNICODE, hostCodePage: '1148', cgcsgid: '0x02b7047c', kybdtype: 'BLI' },
  { name: 'cp1149', table: CP1149_TO_UNICODE, hostCodePage: '1149', cgcsgid: '0x02b7047d', kybdtype: 'ICB' },
  { name: 'cp1158', table: CP1158_TO_UNICODE, hostCodePage: '1158', cgcsgid: '1158', kybdtype: 'UAB' },
  { name: 'cp1160', table: CP1160_TO_UNICODE, hostCodePage: '1160', cgcsgid: '0x05730488', kybdtype: 'THB' },
];

/** x3270's aliases for the single-byte pages: alias -> canonical name. */
export const ALIASES: ReadonlyMap<string, string> = new Map([
  ['belgian', 'cp500'],
  ['belgian-euro', 'cp1148'],
  ['brazilian', 'cp275'],
  ['cp37', 'cp037'],
  ['finnish', 'cp278'],
  ['finnish-euro', 'cp1143'],
  ['french', 'cp297'],
  ['french-euro', 'cp1147'],
  ['german', 'cp273'],
  ['german-euro', 'cp1141'],
  ['greek', 'cp875'],
  ['hebrew', 'cp424'],
  ['hebrew-old', 'cp803'],
  ['icelandic', 'cp871'],
  ['icelandic-euro', 'cp1149'],
  ['italian', 'cp280'],
  ['italian-euro', 'cp1144'],
  ['norwegian', 'cp277'],
  ['norwegian-euro', 'cp1142'],
  ['oldibm', 'bracket'],
  ['bracket437', 'bracket'],
  ['polish', 'cp870'],
  ['russian', 'cp880'],
  ['slovenian', 'cp870'],
  ['spanish', 'cp284'],
  ['spanish-euro', 'cp1145'],
  ['swedish', 'cp278'],
  ['swedish-euro', 'cp1143'],
  ['thai', 'cp1160'],
  ['turkish', 'cp1026'],
  ['uk', 'cp285'],
  ['uk-euro', 'cp1146'],
  ['ukrainian', 'cp1123'],
  ['ukrainian-euro', 'cp1158'],
  ['us', 'cp037'],
  ['us-euro', 'cp1140'],
  ['us-intl', 'cp037'],
]);

/** x3270's charsetList, single-byte lines, in order. `Euro>` in a label is a submenu. */
export const MENU: readonly { readonly label: string; readonly name: string }[] = [
  { label: "U.S. English (CP 037)", name: 'cp037' },
  { label: "Bracket (CP 037, modified)", name: 'bracket' },
  { label: "Euro>U.S. English (CP 1140)", name: 'cp1140' },
  { label: "Euro>Belgian (CP 1148)", name: 'cp1148' },
  { label: "Euro>Finnish (CP 1143)", name: 'cp1143' },
  { label: "Euro>French (CP 1147)", name: 'cp1147' },
  { label: "Euro>German (CP 1141)", name: 'cp1141' },
  { label: "Euro>Icelandic (CP 1149)", name: 'cp1149' },
  { label: "Euro>Italian (CP 1144)", name: 'cp1144' },
  { label: "Euro>Norwegian (CP 1142)", name: 'cp1142' },
  { label: "Euro>Spanish (CP 1145)", name: 'cp1145' },
  { label: "Euro>Ukrainian (CP 1158)", name: 'cp1158' },
  { label: "Euro>United Kingdom (CP 1146)", name: 'cp1146' },
  { label: "Belgian (CP 500)", name: 'cp500' },
  { label: "Brazilian (CP 275)", name: 'cp275' },
  { label: "Finnish (CP 278)", name: 'cp278' },
  { label: "French (CP 297)", name: 'cp297' },
  { label: "German (CP 273)", name: 'cp273' },
  { label: "Greek (CP 875)", name: 'cp875' },
  { label: "Hebrew (CP 424)", name: 'cp424' },
  { label: "Icelandic (CP 871)", name: 'cp871' },
  { label: "Italian (CP 280)", name: 'cp280' },
  { label: "Norwegian (CP 277)", name: 'cp277' },
  { label: "Open Systems (CP 1047)", name: 'cp1047' },
  { label: "Polish (CP 870)", name: 'cp870' },
  { label: "Russian (CP 880)", name: 'cp880' },
  { label: "Slovenian (CP 870)", name: 'cp870' },
  { label: "Spanish (CP 284)", name: 'cp284' },
  { label: "Thai (CP 1160)", name: 'cp1160' },
  { label: "Turkish (CP 1026)", name: 'cp1026' },
  { label: "Ukrainian (CP 1123)", name: 'cp1123' },
  { label: "United Kingdom (CP 285)", name: 'cp285' },
];
