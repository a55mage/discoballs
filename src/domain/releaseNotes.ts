export type NotesBlock = { kind: "heading" | "text"; text: string } | { kind: "list"; items: string[] };

/** Splits release notes into headings, lists and paragraphs: the only Markdown they use. */
export function parseReleaseNotes(notes: string): NotesBlock[] {
  const blocks: NotesBlock[] = [];
  let isContinuing = false;
  for (const raw of notes.split(/\r?\n/)) {
    const line = raw.trim().replace(/[`*]{1,2}([^`*]+)[`*]{1,2}/g, "$1");
    const last = blocks[blocks.length - 1];
    if (!line) {
      isContinuing = false;
    } else if (/^#+\s/.test(line)) {
      blocks.push({ kind: "heading", text: line.replace(/^#+\s+/, "") });
      isContinuing = false;
    } else if (/^[-*]\s/.test(line)) {
      const item = line.slice(2).trim();
      if (last?.kind === "list") last.items.push(item);
      else blocks.push({ kind: "list", items: [item] });
      isContinuing = true;
    } else if (isContinuing && last?.kind === "list") {
      last.items[last.items.length - 1] += ` ${line}`;
    } else if (isContinuing && last?.kind === "text") {
      last.text += ` ${line}`;
    } else {
      blocks.push({ kind: "text", text: line });
      isContinuing = true;
    }
  }
  return blocks;
}
