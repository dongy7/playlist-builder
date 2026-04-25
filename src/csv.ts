export interface Track {
  title: string;
  artist: string;
  album?: string;
  year?: string;
}

const REQUIRED_COLUMNS = ["title", "artist"] as const;

export function parseCsv(input: string): Track[] {
  const rows = parseRows(input);
  if (rows.length === 0) throw new Error("CSV is empty");

  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  for (const required of REQUIRED_COLUMNS) {
    if (!header.includes(required)) {
      throw new Error(
        `CSV is missing required column "${required}". Found: ${header.join(", ")}`,
      );
    }
  }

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
