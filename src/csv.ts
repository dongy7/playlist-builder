export interface ClassicalMetadata {
  composer: string;
  work: string;
  movement: string;
  performer: string;
}

export interface Track {
  title: string;
  artist: string;
  album?: string;
  year?: string;
  classical?: ClassicalMetadata;
}

const POPULAR_REQUIRED = ["title", "artist"] as const;
const CLASSICAL_REQUIRED = ["composer", "work", "movement", "performer"] as const;

export function parseCsv(input: string): Track[] {
  const rows = parseRows(input);
  if (rows.length === 0) throw new Error("CSV is empty");

  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const isClassical = CLASSICAL_REQUIRED.every((c) => header.includes(c));
  const isPopular = POPULAR_REQUIRED.every((c) => header.includes(c));

  if (!isPopular && !isClassical) {
    throw new Error(
      `CSV header must contain either ${POPULAR_REQUIRED.join("/")} ` +
        `or ${CLASSICAL_REQUIRED.join("/")}. Found: ${header.join(", ")}`,
    );
  }

  return isClassical ? parseClassicalRows(header, rows) : parsePopularRows(header, rows);
}

function parsePopularRows(header: string[], rows: string[][]): Track[] {
  const idx = {
    title: header.indexOf("title"),
    artist: header.indexOf("artist"),
    album: header.indexOf("album"),
    year: header.indexOf("year"),
  };

  const tracks: Track[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.length === 1 && row[0] === "") continue;
    const title = row[idx.title]?.trim() ?? "";
    const artist = row[idx.artist]?.trim() ?? "";
    if (!title || !artist) continue;
    tracks.push({
      title,
      artist,
      album: idx.album >= 0 ? row[idx.album]?.trim() || undefined : undefined,
      year: idx.year >= 0 ? row[idx.year]?.trim() || undefined : undefined,
    });
  }
  return tracks;
}

function parseClassicalRows(header: string[], rows: string[][]): Track[] {
  const idx = {
    composer: header.indexOf("composer"),
    work: header.indexOf("work"),
    movement: header.indexOf("movement"),
    performer: header.indexOf("performer"),
  };

  const tracks: Track[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.length === 1 && row[0] === "") continue;
    const composer = row[idx.composer]?.trim() ?? "";
    const work = row[idx.work]?.trim() ?? "";
    const movement = row[idx.movement]?.trim() ?? "";
    const performer = row[idx.performer]?.trim() ?? "";
    if (!work || !movement || !performer) continue;
    tracks.push({
      title: `${work}: ${movement}`,
      artist: performer,
      classical: { composer, work, movement, performer },
    });
  }
  return tracks;
}

function parseRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const text = input.replace(/^﻿/, "");

  while (i < text.length) {
    const c = text[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += c;
        i++;
      }
    } else {
      if (c === '"') {
        inQuotes = true;
        i++;
      } else if (c === ",") {
        row.push(field);
        field = "";
        i++;
      } else if (c === "\n" || c === "\r") {
        row.push(field);
        field = "";
        rows.push(row);
        row = [];
        if (c === "\r" && text[i + 1] === "\n") i += 2;
        else i++;
      } else {
        field += c;
        i++;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
