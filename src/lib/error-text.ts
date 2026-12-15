// The words of src/app/global-error.tsx, which replaces the whole page when the
// shop's own layout fails, so it can't get them from next-intl (server only) or
// from the layout. A copy of the "Errors" messages; src/lib/error-text.test.ts
// checks it equals messages/*.json, which stay the source.

export const GLOBAL_ERROR_TEXT = {
  "am": {
    "title": "ችግር ተፈጥሯል",
    "text": "ይህ ገጽ መጫን አልቻለም። እባክዎ እንደገና ይሞክሩ። ችግሩ ከቀጠለ ይደውሉልን።",
    "retry": "እንደገና ይሞክሩ"
  },
  "om": {
    "title": "Rakkoon uumameera",
    "text": "Fuulli kun fe’amuu hin dandeenye. Mee irra deebi’aa yaalaa. Yoo itti fufe nu bilbilaa.",
    "retry": "Irra deebi’aa yaalaa"
  },
  "en": {
    "title": "Something went wrong",
    "text": "This page could not load. Please try again. If it keeps happening, call us.",
    "retry": "Try again"
  }
} as const;
