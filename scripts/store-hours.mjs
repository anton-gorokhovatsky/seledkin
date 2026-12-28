export const validHours = hours => hours && typeof hours.open === "string" && typeof hours.close === "string"
  && /^([01]\d|2[0-3]):[0-5]\d$/.test(hours.open)
  && /^([01]\d|2[0-3]):[0-5]\d$/.test(hours.close) && hours.open < hours.close;
export const validDate = value => {
  const parsed = new Date(`${value}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export function validExceptions(entries) {
  return entries != null && typeof entries === "object" && !Array.isArray(entries)
    && Object.entries(entries).every(([day, hours]) => validDate(day) &&
      (hours === null || (Object.keys(hours).length === 2 && validHours(hours))));
}

export function storeModule(store) {
  return `// Generated from content/site.json by pnpm build:site.\nexport const store = ${JSON.stringify(store, null, 2)};\n`;
}

export function withOpeningHours(html, store) {
  return html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (_, start, source, end) => {
    const data = JSON.parse(source);
    data.openingHours = `Mo-Su ${store.hours.open}-${store.hours.close}`;
    const exceptions = Object.entries(store.exceptions).map(([date, hours]) => ({
      "@type": "OpeningHoursSpecification", validFrom: date, validThrough: date,
      opens: hours?.open ?? "00:00", closes: hours?.close ?? "00:00",
    }));
    if (exceptions.length) data.specialOpeningHoursSpecification = exceptions;
    else delete data.specialOpeningHoursSpecification;
    return `${start}\n${JSON.stringify(data, null, 2).split("\n").map(line => `      ${line}`).join("\n")}\n    ${end}`;
  });
}
