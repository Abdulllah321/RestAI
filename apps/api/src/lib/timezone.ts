/**
 * Branch timezone utilities (supports any IANA timezone including US DST zones
 * such as America/New_York, America/Chicago, America/Los_Angeles, and America/Lima).
 * Keeps legacy `peru*` exports intact with America/Lima default for compatibility.
 */

const PERU_OFFSET_MS = -5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const CIVIL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Compute UTC offset in milliseconds for an IANA timezone at a given instant. */
export function getTimeZoneOffsetMs(date: Date, timeZone: string = "America/Lima"): number {
  if (timeZone === "America/Lima") return PERU_OFFSET_MS;
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const parts = dtf.formatToParts(date);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    let hour = get("hour");
    if (hour === 24) hour = 0;
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
    return asUtc - Math.floor(date.getTime() / 1000) * 1000;
  } catch {
    return PERU_OFFSET_MS;
  }
}

export function branchCivilDate(date: Date = new Date(), timeZone: string = "America/Lima"): string {
  if (timeZone === "America/Lima") {
    const peruTime = new Date(date.getTime() + PERU_OFFSET_MS);
    const y = peruTime.getUTCFullYear();
    const m = String(peruTime.getUTCMonth() + 1).padStart(2, "0");
    const d = String(peruTime.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  try {
    const dtf = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return dtf.format(date);
  } catch {
    return branchCivilDate(date, "America/Lima");
  }
}

export function branchCivilDayStart(dateStr: string, timeZone: string = "America/Lima"): Date {
  const m = CIVIL_DATE_RE.exec(dateStr);
  if (!m) {
    return branchStartOfDay(new Date(dateStr), timeZone);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const approxUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  const offset1 = getTimeZoneOffsetMs(new Date(approxUtc), timeZone);
  const candidate = new Date(approxUtc - offset1);
  // Refine once in case midnight crossed a DST transition
  const offset2 = getTimeZoneOffsetMs(candidate, timeZone);
  return offset2 !== offset1 ? new Date(approxUtc - offset2) : candidate;
}

export function branchCivilDayEnd(dateStr: string, timeZone: string = "America/Lima"): Date {
  const m = CIVIL_DATE_RE.exec(dateStr);
  if (!m) {
    return new Date(branchCivilDayStart(dateStr, timeZone).getTime() + DAY_MS);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
  const nextStr = `${nextDay.getUTCFullYear()}-${String(nextDay.getUTCMonth() + 1).padStart(2, "0")}-${String(nextDay.getUTCDate()).padStart(2, "0")}`;
  return branchCivilDayStart(nextStr, timeZone);
}

export function branchStartOfDay(date: Date = new Date(), timeZone: string = "America/Lima"): Date {
  return branchCivilDayStart(branchCivilDate(date, timeZone), timeZone);
}

export function branchEndOfDay(date: Date = new Date(), timeZone: string = "America/Lima"): Date {
  return branchCivilDayEnd(branchCivilDate(date, timeZone), timeZone);
}

/**
 * Returns the start of the Peru day (UTC-5) that CONTAINS the given instant,
 * expressed as a UTC Date object.
 *
 * OJO: el argumento es un INSTANTE, no una fecha civil. `new Date("2026-08-07")`
 * se parsea como medianoche UTC, que en Lima todavía es el 6 de agosto a las
 * 19:00 — pasarlo aquí devuelve el día anterior. Para una fecha civil peruana
 * ("YYYY-MM-DD" tal como la escribe el usuario) usa `peruCivilDayStart`.
 */
export function peruStartOfDay(date: Date = new Date()): Date {
  const peruTime = new Date(date.getTime() + PERU_OFFSET_MS);
  return new Date(
    Date.UTC(peruTime.getUTCFullYear(), peruTime.getUTCMonth(), peruTime.getUTCDate()) - PERU_OFFSET_MS,
  );
}

/**
 * Returns the end of the Peru day containing the given instant,
 * expressed as a UTC Date object (start of next day, exclusive).
 */
export function peruEndOfDay(date: Date = new Date()): Date {
  return new Date(peruStartOfDay(date).getTime() + DAY_MS);
}

/**
 * Convierte una fecha civil peruana ("YYYY-MM-DD") en el instante UTC de su
 * medianoche en Lima.
 *
 *   peruCivilDayStart("2026-08-07") -> 2026-08-07T05:00:00Z  (= 07/08 00:00 Lima)
 *
 * Este es el helper correcto para los filtros de rango de los reportes: el
 * usuario elige "07/08" en un DatePicker y espera el día 7 peruano, no la
 * ventana que resulte de interpretar esa cadena como UTC.
 */
export function peruCivilDayStart(dateStr: string): Date {
  const m = CIVIL_DATE_RE.exec(dateStr);
  if (!m) {
    // Fallback tolerante: si no es una fecha civil, se trata como instante.
    return peruStartOfDay(new Date(dateStr));
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return new Date(Date.UTC(year, month - 1, day) - PERU_OFFSET_MS);
}

/**
 * Fin (exclusivo) de una fecha civil peruana: medianoche del día siguiente en Lima.
 *
 *   peruCivilDayEnd("2026-08-07") -> 2026-08-08T05:00:00Z
 */
export function peruCivilDayEnd(dateStr: string): Date {
  return new Date(peruCivilDayStart(dateStr).getTime() + DAY_MS);
}

/**
 * La fecha civil peruana ("YYYY-MM-DD") correspondiente a un instante.
 * Útil para sellar registros diarios (arqueo de caja, resúmenes) con el día
 * operativo del local y no con el día UTC.
 */
export function peruCivilDate(date: Date = new Date()): string {
  const peruTime = new Date(date.getTime() + PERU_OFFSET_MS);
  const y = peruTime.getUTCFullYear();
  const m = String(peruTime.getUTCMonth() + 1).padStart(2, "0");
  const d = String(peruTime.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
