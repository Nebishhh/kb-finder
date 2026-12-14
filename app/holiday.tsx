"use client";

import { useSyncExternalStore } from "react";

import { activeHolidayId, HOLIDAY_GREETINGS, type HolidayId } from "@/lib/holiday";

// The server cannot know the visitor's date, so the server HTML and the
// hydration render have no holiday; the browser's own date (or ?holiday=)
// takes over right after. The result is a string, so React sees a stable value.
function subscribe(): () => void {
  return () => {};
}

function clientHoliday(): HolidayId | null {
  return activeHolidayId(window.location.search, new Date());
}

function serverHoliday(): HolidayId | null {
  return null;
}

function useHolidayId(): HolidayId | null {
  return useSyncExternalStore(subscribe, clientHoliday, serverHoliday);
}

// Static watercolor art beside the content column, never behind any text: a
// tall panel at the top and a low ground strip at the bottom of the page, on
// each side. Decorative only. Which images show, light or dark, at what size
// and from which screen size, is decided in globals.css.
export function HolidayArt() {
  const id = useHolidayId();
  if (id === null) return null;
  return (
    <>
      <div className="holiday-art holiday-panel holiday-art--left" data-holiday={id} aria-hidden="true" />
      <div className="holiday-art holiday-panel holiday-art--right" data-holiday={id} aria-hidden="true" />
      <div className="holiday-art holiday-strip holiday-art--left" data-holiday={id} aria-hidden="true" />
      <div className="holiday-art holiday-strip holiday-art--right" data-holiday={id} aria-hidden="true" />
    </>
  );
}

// One greeting line above the title. The line is always there, empty on
// ordinary days, so nothing below it moves when the greeting appears. Its
// color per holiday comes from globals.css through data-holiday.
export function HolidayGreeting() {
  const id = useHolidayId();
  if (id === null) return <p className="holiday-greeting" />;
  return (
    <p className="holiday-greeting" data-holiday={id}>
      {HOLIDAY_GREETINGS[id]}
    </p>
  );
}
