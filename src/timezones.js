// /src/timezones.js
import { getTimeZones } from '@vvo/tzdb';
import { DateTime } from 'luxon';
const timeZones = getTimeZones();

/** Normalize legacy timezone names to modern IANA names */
export function normalizeTimezoneName(tz) {
  // Map legacy timezone names to modern equivalents
  const legacyMap = {
    'Asia/Calcutta': 'Asia/Kolkata',
  };
  return legacyMap[tz] || tz;
}

/** Convert minutes offset to "GMT+H[:MM]" */
function toGmtString(minutes) {
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `GMT${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/** Prefer a nice city label if available */
function pickCity(tz) {
  if (tz.mainCities?.length) return tz.mainCities[0];
  const fromGroup = tz.group?.[0]?.split('/').pop();
  if (fromGroup) return fromGroup.replace(/_/g, ' ');
  return tz.name.split('/').pop().replace(/_/g, ' ');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Does this zone use daylight saving this year, and in which months do clocks change?
 *  Steps month by month, then narrows each offset change down to the exact day. */
function dstSummary(zone) {
  const year = new Date().getFullYear();
  let startMonth = null;
  let endMonth = null;
  let prev = DateTime.fromObject({ year, month: 1, day: 1, hour: 12 }, { zone });
  if (!prev.isValid) return { observesDst: false, dstMonths: null };
  for (let i = 0; i < 12; i++) {
    const cur = prev.plus({ months: 1 });
    if (cur.offset !== prev.offset) {
      let day = prev.plus({ days: 1 });
      while (day.offset === prev.offset) day = day.plus({ days: 1 });
      if (day.offset > prev.offset && startMonth === null) startMonth = day.month - 1;
      if (day.offset < prev.offset && endMonth === null) endMonth = day.month - 1;
    }
    prev = cur;
  }
  if (startMonth === null || endMonth === null) return { observesDst: false, dstMonths: null };
  return { observesDst: true, dstMonths: `${MONTHS[startMonth]}–${MONTHS[endMonth]}` };
}

/** One entry per IANA timezone */
export const timezoneData = timeZones.map((tz) => ({
  city: pickCity(tz),
  country: tz.countryName,
  gmt: toGmtString(tz.currentTimeOffsetInMinutes),
  value: tz.name, // e.g., "Asia/Kolkata"
  countryCode: tz.countryCode,
  ...dstSummary(tz.name), // observesDst, dstMonths ("Mar–Nov")
}));

/** Optional: one primary entry per country (first seen) */
export const timezoneDataPrimaryPerCountry = (() => {
  const seen = new Set();
  const list = [];
  for (const tz of timeZones) {
    if (seen.has(tz.countryName)) continue;
    seen.add(tz.countryName);
    list.push({
      city: pickCity(tz),
      country: tz.countryName,
      gmt: toGmtString(tz.currentTimeOffsetInMinutes),
      value: tz.name,
      countryCode: tz.countryCode,
    });
  }
  return list.sort((a, b) => a.country.localeCompare(b.country));
})();

export const countryCodeToPrimaryTimezone = (() => {
  const map = {};
  for (const tz of timeZones) {
    if (!tz.countryCode || map[tz.countryCode]) continue;
    map[tz.countryCode] = {
      value: tz.name,
      city: pickCity(tz),
      country: tz.countryName,
      gmt: toGmtString(tz.currentTimeOffsetInMinutes),
    };
  }
  return map;
})();
